import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { StatusCobertura } from "@prisma/client"
import {
    verifyAgentApiKey,
    resolveAgentActorUserId
} from "@/lib/agent-auth"
import {
    createPayableFromCobertura,
    createPayableFromGroupedCoberturas
} from "@/lib/contaazul"
import { notifyStatusChange } from "@/lib/email"

interface LotePayload {
    acao: "APROVAR" | "REPROVAR" | "AJUSTE"
    nivel: "N1" | "N2"
    ids: string[]
    aprovadorNome?: string
    observacao?: string
    motivoReprovacao?: string
    motivoAjuste?: string
}

interface ItemResultado {
    id: string
    status: "OK" | "IGNORADO_JA_PROCESSADO" | "ERRO"
    novoStatus: string | null
    contaAzulId: string | null
    erro: string | null
}

export async function POST(req: NextRequest) {
    const authError = verifyAgentApiKey(req)
    if (authError) return authError

    try {
        const body = (await req.json()) as Partial<LotePayload>
        const acao = typeof body.acao === "string" ? body.acao.trim().toUpperCase() : ""
        const nivel = typeof body.nivel === "string" ? body.nivel.trim().toUpperCase() : ""
        const rawIds = Array.isArray(body.ids) ? body.ids : []
        const aprovadorNome = (body.aprovadorNome || "Agente Auditor").trim()
        const observacao = (body.observacao || "").trim()
        const motivoReprovacao = (body.motivoReprovacao || "").trim()
        const motivoAjuste = (body.motivoAjuste || observacao || motivoReprovacao).trim()

        if (acao !== "APROVAR" && acao !== "REPROVAR" && acao !== "AJUSTE") {
            return NextResponse.json(
                { error: "Campo 'acao' inválido. Use 'APROVAR', 'REPROVAR' ou 'AJUSTE'." },
                { status: 400 }
            )
        }

        if (nivel !== "N1" && nivel !== "N2") {
            return NextResponse.json(
                { error: "Campo 'nivel' inválido. Use 'N1' ou 'N2'." },
                { status: 400 }
            )
        }

        if (rawIds.length === 0) {
            return NextResponse.json(
                { error: "Campo 'ids' deve ser um array não-vazio de IDs de diárias." },
                { status: 400 }
            )
        }

        if (acao === "REPROVAR" && !motivoReprovacao) {
            return NextResponse.json(
                { error: "Campo 'motivoReprovacao' é obrigatório quando acao = REPROVAR." },
                { status: 400 }
            )
        }

        if (acao === "AJUSTE" && !motivoAjuste) {
            return NextResponse.json(
                { error: "Campo 'observacao' (ou 'motivoAjuste') é obrigatório quando acao = AJUSTE." },
                { status: 400 }
            )
        }

        // Deduplica preservando ordem
        const uniqueIds = Array.from(
            new Set(rawIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0))
        )

        const actorUserId = await resolveAgentActorUserId(aprovadorNome)

        const coberturas = await prisma.cobertura.findMany({
            where: { id: { in: uniqueIds } },
            include: { diarista: true, posto: true, empresa: true }
        })
        const coberturaById = new Map(coberturas.map((c) => [c.id, c]))

        const resultadosMap = new Map<string, ItemResultado>()
        const approvedFinalItems: { id: string; empresaId: string | null; diaristaId: string }[] = []

        // Processamento item a item com isolamento de erros e idempotência estrita
        for (const id of uniqueIds) {
            try {
                const cob = coberturaById.get(id)
                if (!cob) {
                    resultadosMap.set(id, {
                        id,
                        status: "ERRO",
                        novoStatus: null,
                        contaAzulId: null,
                        erro: "Diária não encontrada."
                    })
                    continue
                }

                const currentStatus = cob.status

                if (acao === "APROVAR") {
                    if (nivel === "N1") {
                        // Idempotência estrita N1
                        if (
                            currentStatus === "APROVADO_N1" ||
                            currentStatus === "APROVADO" ||
                            currentStatus === "PAGO" ||
                            Boolean(cob.contaAzulPayableId)
                        ) {
                            resultadosMap.set(id, {
                                id,
                                status: "IGNORADO_JA_PROCESSADO",
                                novoStatus: currentStatus,
                                contaAzulId: cob.contaAzulPayableId || null,
                                erro: null
                            })
                            continue
                        }

                        if (currentStatus !== "PENDENTE") {
                            resultadosMap.set(id, {
                                id,
                                status: "ERRO",
                                novoStatus: currentStatus,
                                contaAzulId: cob.contaAzulPayableId || null,
                                erro: `Status atual (${currentStatus}) não permite aprovação N1.`
                            })
                            continue
                        }

                        const justificativaN1 = `[${aprovadorNome}] ${observacao || "Aprovado em lote N1"}`.trim()

                        const updated = await prisma.cobertura.updateMany({
                            where: {
                                id: cob.id,
                                status: "PENDENTE",
                                contaAzulPayableId: null
                            },
                            data: {
                                status: "APROVADO_N1",
                                aprovadorN1Id: actorUserId,
                                dataAprovacaoN1: new Date(),
                                justificativaAprovacaoN1: justificativaN1
                            }
                        })

                        if (updated.count === 0) {
                            const refreshed = await prisma.cobertura.findUnique({ where: { id: cob.id } })
                            resultadosMap.set(id, {
                                id,
                                status: "IGNORADO_JA_PROCESSADO",
                                novoStatus: refreshed?.status || currentStatus,
                                contaAzulId: refreshed?.contaAzulPayableId || null,
                                erro: null
                            })
                            continue
                        }

                        await prisma.historicoWorkflow.create({
                            data: {
                                coberturaId: cob.id,
                                deStatus: currentStatus,
                                paraStatus: "APROVADO_N1",
                                usuarioId: actorUserId,
                                observacao: `Ação em Lote via Agente: APROVAR (N1 - ${aprovadorNome}). ${observacao}`.trim()
                            }
                        })

                        resultadosMap.set(id, {
                            id,
                            status: "OK",
                            novoStatus: "APROVADO_N1",
                            contaAzulId: null,
                            erro: null
                        })
                    } else {
                        // nivel === "N2" (Aprovação Final)
                        // Idempotência estrita N2: se já aprovado/pago ou já tem contaAzulPayableId, ignora
                        if (
                            currentStatus === "APROVADO" ||
                            currentStatus === "PAGO" ||
                            Boolean(cob.contaAzulPayableId)
                        ) {
                            resultadosMap.set(id, {
                                id,
                                status: "IGNORADO_JA_PROCESSADO",
                                novoStatus: currentStatus,
                                contaAzulId: cob.contaAzulPayableId || null,
                                erro: null
                            })
                            continue
                        }

                        if (currentStatus !== "APROVADO_N1") {
                            resultadosMap.set(id, {
                                id,
                                status: "ERRO",
                                novoStatus: currentStatus,
                                contaAzulId: cob.contaAzulPayableId || null,
                                erro: `Status atual (${currentStatus}) exige aprovação N1 prévia antes da aprovação N2.`
                            })
                            continue
                        }

                        const justificativaN2 = `[${aprovadorNome}] ${observacao || "Aprovado em lote N2"}`.trim()

                        const updated = await prisma.cobertura.updateMany({
                            where: {
                                id: cob.id,
                                status: "APROVADO_N1",
                                contaAzulPayableId: null
                            },
                            data: {
                                status: "APROVADO",
                                aprovadorId: actorUserId,
                                dataAprovacao: new Date(),
                                justificativaAprovacaoN2: justificativaN2
                            }
                        })

                        if (updated.count === 0) {
                            const refreshed = await prisma.cobertura.findUnique({ where: { id: cob.id } })
                            resultadosMap.set(id, {
                                id,
                                status: "IGNORADO_JA_PROCESSADO",
                                novoStatus: refreshed?.status || currentStatus,
                                contaAzulId: refreshed?.contaAzulPayableId || null,
                                erro: null
                            })
                            continue
                        }

                        await prisma.historicoWorkflow.create({
                            data: {
                                coberturaId: cob.id,
                                deStatus: currentStatus,
                                paraStatus: "APROVADO",
                                usuarioId: actorUserId,
                                observacao: `Ação em Lote via Agente: APROVAR (N2 - ${aprovadorNome}). ${observacao}`.trim()
                            }
                        })

                        approvedFinalItems.push({
                            id: cob.id,
                            empresaId: cob.empresaId,
                            diaristaId: cob.diaristaId
                        })

                        resultadosMap.set(id, {
                            id,
                            status: "OK",
                            novoStatus: "APROVADO",
                            contaAzulId: null,
                            erro: null
                        })
                    }
                } else if (acao === "REPROVAR") {
                    // acao === "REPROVAR"
                    if (currentStatus === "REPROVADO") {
                        resultadosMap.set(id, {
                            id,
                            status: "IGNORADO_JA_PROCESSADO",
                            novoStatus: "REPROVADO",
                            contaAzulId: cob.contaAzulPayableId || null,
                            erro: null
                        })
                        continue
                    }

                    if (currentStatus === "PAGO" || Boolean(cob.contaAzulPayableId)) {
                        resultadosMap.set(id, {
                            id,
                            status: "ERRO",
                            novoStatus: currentStatus,
                            contaAzulId: cob.contaAzulPayableId || null,
                            erro: "Diária já paga ou integrada ao Conta Azul; não pode ser reprovada."
                        })
                        continue
                    }

                    const expectedStatus: StatusCobertura = nivel === "N1" ? "PENDENTE" : "APROVADO_N1"
                    if (currentStatus !== expectedStatus) {
                        resultadosMap.set(id, {
                            id,
                            status: "ERRO",
                            novoStatus: currentStatus,
                            contaAzulId: cob.contaAzulPayableId || null,
                            erro: `Status atual (${currentStatus}) não permite reprovação no nível ${nivel} (esperado: ${expectedStatus}).`
                        })
                        continue
                    }

                    const justificativaFinal = `[${nivel} - ${aprovadorNome}] ${motivoReprovacao}`.trim()

                    const updated = await prisma.cobertura.updateMany({
                        where: {
                            id: cob.id,
                            status: expectedStatus,
                            contaAzulPayableId: null
                        },
                        data: {
                            status: "REPROVADO",
                            justificativaReprovacao: justificativaFinal
                        }
                    })

                    if (updated.count === 0) {
                        const refreshed = await prisma.cobertura.findUnique({ where: { id: cob.id } })
                        resultadosMap.set(id, {
                            id,
                            status: "IGNORADO_JA_PROCESSADO",
                            novoStatus: refreshed?.status || currentStatus,
                            contaAzulId: refreshed?.contaAzulPayableId || null,
                            erro: null
                        })
                        continue
                    }

                    await prisma.historicoWorkflow.create({
                        data: {
                            coberturaId: cob.id,
                            deStatus: currentStatus,
                            paraStatus: "REPROVADO",
                            usuarioId: actorUserId,
                            observacao: `Ação em Lote via Agente: REPROVAR (${nivel} - ${aprovadorNome}). ${motivoReprovacao}`.trim()
                        }
                    })

                    try {
                        await notifyStatusChange(cob.id, "REPROVADO", justificativaFinal)
                    } catch (notifyErr) {
                        console.error(`[AGENT LOTE] Falha ao notificar reprovação da diária ${cob.id}:`, notifyErr)
                    }

                    resultadosMap.set(id, {
                        id,
                        status: "OK",
                        novoStatus: "REPROVADO",
                        contaAzulId: null,
                        erro: null
                    })
                } else {
                    // acao === "AJUSTE"
                    if (currentStatus === "AJUSTE") {
                        resultadosMap.set(id, {
                            id,
                            status: "IGNORADO_JA_PROCESSADO",
                            novoStatus: "AJUSTE",
                            contaAzulId: cob.contaAzulPayableId || null,
                            erro: null
                        })
                        continue
                    }

                    if (currentStatus === "PAGO" || Boolean(cob.contaAzulPayableId)) {
                        resultadosMap.set(id, {
                            id,
                            status: "ERRO",
                            novoStatus: currentStatus,
                            contaAzulId: cob.contaAzulPayableId || null,
                            erro: "Diária já paga ou integrada ao Conta Azul; não pode solicitar ajuste."
                        })
                        continue
                    }

                    const expectedStatus: StatusCobertura = nivel === "N1" ? "PENDENTE" : "APROVADO_N1"
                    if (currentStatus !== expectedStatus) {
                        resultadosMap.set(id, {
                            id,
                            status: "ERRO",
                            novoStatus: currentStatus,
                            contaAzulId: cob.contaAzulPayableId || null,
                            erro: `Status atual (${currentStatus}) não permite solicitar ajuste no nível ${nivel} (esperado: ${expectedStatus}).`
                        })
                        continue
                    }

                    const ajusteFinal = `[${nivel} - ${aprovadorNome}] ${motivoAjuste}`.trim()

                    const updated = await prisma.cobertura.updateMany({
                        where: {
                            id: cob.id,
                            status: expectedStatus,
                            contaAzulPayableId: null
                        },
                        data: {
                            status: "AJUSTE",
                            ajusteSolicitado: ajusteFinal
                        }
                    })

                    if (updated.count === 0) {
                        const refreshed = await prisma.cobertura.findUnique({ where: { id: cob.id } })
                        resultadosMap.set(id, {
                            id,
                            status: "IGNORADO_JA_PROCESSADO",
                            novoStatus: refreshed?.status || currentStatus,
                            contaAzulId: refreshed?.contaAzulPayableId || null,
                            erro: null
                        })
                        continue
                    }

                    await prisma.historicoWorkflow.create({
                        data: {
                            coberturaId: cob.id,
                            deStatus: currentStatus,
                            paraStatus: "AJUSTE",
                            usuarioId: actorUserId,
                            observacao: `Ação em Lote via Agente: AJUSTE (${nivel} - ${aprovadorNome}). ${motivoAjuste}`.trim()
                        }
                    })

                    try {
                        await notifyStatusChange(cob.id, "AJUSTE", ajusteFinal)
                    } catch (notifyErr) {
                        console.error(`[AGENT LOTE] Falha ao notificar ajuste da diária ${cob.id}:`, notifyErr)
                    }

                    resultadosMap.set(id, {
                        id,
                        status: "OK",
                        novoStatus: "AJUSTE",
                        contaAzulId: null,
                        erro: null
                    })
                }
            } catch (itemErr: any) {
                console.error(`[AGENT LOTE] Erro ao processar diária ${id}:`, itemErr)
                resultadosMap.set(id, {
                    id,
                    status: "ERRO",
                    novoStatus: null,
                    contaAzulId: null,
                    erro: itemErr?.message || "Erro desconhecido ao processar item."
                })
            }
        }

        // Disparo oficial para o Conta Azul quando houver aprovações finais (N2 -> APROVADO)
        // Reutiliza EXATAMENTE o mesmo agrupamento e funções de /api/approver/batch
        if (approvedFinalItems.length > 0) {
            const groupMap = new Map<string, string[]>()
            for (const item of approvedFinalItems) {
                const empId = item.empresaId || "DEFAULT"
                const key = `${empId}_${item.diaristaId}`
                if (!groupMap.has(key)) groupMap.set(key, [])
                groupMap.get(key)!.push(item.id)
            }

            for (const [, cobIds] of Array.from(groupMap.entries())) {
                try {
                    // Checagem defensiva adicional de idempotência antes de chamar a API externa do Conta Azul
                    const freshItems = await prisma.cobertura.findMany({
                        where: { id: { in: cobIds } },
                        select: { id: true, contaAzulPayableId: true }
                    })
                    const pendingCaIds = freshItems
                        .filter((f) => !f.contaAzulPayableId)
                        .map((f) => f.id)

                    if (pendingCaIds.length === 0) {
                        for (const f of freshItems) {
                            const existingRes = resultadosMap.get(f.id)
                            if (existingRes) {
                                existingRes.contaAzulId = f.contaAzulPayableId || null
                            }
                        }
                        continue
                    }

                    const caResult =
                        pendingCaIds.length === 1
                            ? await createPayableFromCobertura(pendingCaIds[0])
                            : await createPayableFromGroupedCoberturas(pendingCaIds)

                    if (caResult?.skipped) {
                        for (const cobId of pendingCaIds) {
                            await prisma.historicoWorkflow.create({
                                data: {
                                    coberturaId: cobId,
                                    deStatus: "APROVADO",
                                    paraStatus: "APROVADO",
                                    usuarioId: actorUserId,
                                    observacao: `[Sem Custo] Diária R$ 0,00 aprovada via Agente sem lançamento no Contas a Pagar do Conta Azul.`
                                }
                            })
                        }
                    } else if (caResult?.success && caResult?.payableId) {
                        for (const cobId of pendingCaIds) {
                            await prisma.historicoWorkflow.create({
                                data: {
                                    coberturaId: cobId,
                                    deStatus: "APROVADO",
                                    paraStatus: "APROVADO",
                                    usuarioId: actorUserId,
                                    observacao:
                                        pendingCaIds.length > 1
                                            ? `[Conta Azul] Lançamento CONSOLIDADO (${pendingCaIds.length} diárias com rateio) criado com sucesso via Agente (ID: ${caResult.payableId})`
                                            : `[Conta Azul] Lançamento de Contas a Pagar criado com sucesso via Agente (ID: ${caResult.payableId})`
                                }
                            })

                            const resItem = resultadosMap.get(cobId)
                            if (resItem) {
                                resItem.contaAzulId = caResult.payableId
                            }
                        }
                    } else if (caResult?.error) {
                        for (const cobId of pendingCaIds) {
                            await prisma.historicoWorkflow.create({
                                data: {
                                    coberturaId: cobId,
                                    deStatus: "APROVADO",
                                    paraStatus: "APROVADO",
                                    usuarioId: actorUserId,
                                    observacao: `[Conta Azul Falha] Erro ao criar título via Agente: ${caResult.error}`
                                }
                            })

                            const resItem = resultadosMap.get(cobId)
                            if (resItem) {
                                resItem.status = "ERRO"
                                resItem.erro = `Aprovado no banco (APROVADO), mas falhou ao integrar Conta Azul: ${caResult.error}`
                            }
                        }
                    }
                } catch (caErr: any) {
                    console.error("[AGENT LOTE - CONTA AZUL ERROR]", caErr)
                    for (const cobId of cobIds) {
                        const resItem = resultadosMap.get(cobId)
                        if (resItem) {
                            resItem.status = "ERRO"
                            resItem.erro = `Aprovado no banco (APROVADO), mas exceção ao integrar Conta Azul: ${caErr?.message || "Erro desconhecido"}`
                        }
                    }
                }
            }
        }

        const resultados = uniqueIds.map(
            (id) =>
                resultadosMap.get(id) || {
                    id,
                    status: "ERRO" as const,
                    novoStatus: null,
                    contaAzulId: null,
                    erro: "Resultado não registrado."
                }
        )

        const totalProcessados = resultados.filter((r) => r.status === "OK").length
        const totalIgnorados = resultados.filter((r) => r.status === "IGNORADO_JA_PROCESSADO").length
        const totalErros = resultados.filter((r) => r.status === "ERRO").length

        return NextResponse.json({
            totalRecebidos: uniqueIds.length,
            totalProcessados,
            totalIgnorados,
            totalErros,
            resultados
        })
    } catch (error: any) {
        console.error("[AGENT API] POST /api/agent/diarias/lote error:", error)
        return NextResponse.json(
            { error: "Erro interno ao processar lote.", details: error?.message },
            { status: 500 }
        )
    }
}
