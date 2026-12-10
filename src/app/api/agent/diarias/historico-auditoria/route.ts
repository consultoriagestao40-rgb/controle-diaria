import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import {
    verifyAgentApiKey,
    normalizeDigits,
    toDateOnlyString,
    getStatusNormalizado
} from "@/lib/agent-auth"

function formatCpfMask(digits: string): string | null {
    if (digits.length !== 11) return null
    return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`
}

export async function GET(req: NextRequest) {
    const authError = verifyAgentApiKey(req)
    if (authError) return authError

    try {
        const { searchParams } = new URL(req.url)
        const startDateParam = searchParams.get("startDate")
        const endDateParam = searchParams.get("endDate")
        const cpfParam = searchParams.get("cpf")
        const postoParam = searchParams.get("posto")

        // Período padrão: últimos 30 dias se startDate não informado
        const now = new Date()
        const defaultStart = new Date(now)
        defaultStart.setDate(defaultStart.getDate() - 30)
        defaultStart.setUTCHours(0, 0, 0, 0)

        const startDate = startDateParam
            ? new Date(`${startDateParam}T00:00:00.000Z`)
            : defaultStart
        const endDate = endDateParam
            ? new Date(`${endDateParam}T23:59:59.999Z`)
            : new Date(new Date(now).setUTCHours(23, 59, 59, 999))

        if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
            return NextResponse.json(
                { error: "Parâmetros startDate/endDate inválidos. Use formato YYYY-MM-DD." },
                { status: 400 }
            )
        }

        const where: any = {
            data: {
                gte: startDate,
                lte: endDate
            },
            // Ignora reprovadas e canceladas na detecção de duplicidade/frequência ativa
            status: { notIn: ["REPROVADO", "CANCELADO"] }
        }

        if (cpfParam) {
            const cpfDigits = normalizeDigits(cpfParam)
            const maskedCpf = formatCpfMask(cpfDigits)
            const cpfConditions: any[] = [{ cpf: { contains: cpfParam.trim() } }]
            if (cpfDigits) cpfConditions.push({ cpf: { contains: cpfDigits } })
            if (maskedCpf) cpfConditions.push({ cpf: maskedCpf })
            where.diarista = { OR: cpfConditions }
        }

        if (postoParam) {
            where.posto = {
                OR: [
                    { id: postoParam },
                    { nome: { contains: postoParam, mode: "insensitive" } },
                    { centroCustoContaAzulId: postoParam }
                ]
            }
        }

        const coberturas = await prisma.cobertura.findMany({
            where,
            include: {
                diarista: { select: { id: true, nome: true, cpf: true, chavePix: true } },
                posto: { select: { id: true, nome: true, centroCustoContaAzulId: true } },
                empresa: { select: { id: true, nome: true, cnpj: true } },
                motivo: { select: { descricao: true } }
            },
            orderBy: { data: "asc" }
        })

        // 1. Duplicidades: mesmo CPF/diarista + mesma dataServico
        const cpfDataMap = new Map<string, typeof coberturas>()
        // 2. Duplicidades: mesmo posto + mesmo valor + mesma data (ou mesmo posto + mesmo valor + mesmo diarista)
        const postoValorDataMap = new Map<string, typeof coberturas>()
        // 3. Frequência mensal por CPF/diarista
        const freqMensalMap = new Map<
            string,
            {
                diaristaId: string
                nome: string
                cpf: string | null
                mes: string
                quantidadeDiarias: number
                valorTotal: number
                postosSet: Set<string>
                datasSet: Set<string>
                diariasIds: string[]
            }
        >()

        for (const cob of coberturas) {
            const dateStr = toDateOnlyString(cob.data) || "SEM_DATA"
            const mesStr = dateStr.slice(0, 7) // YYYY-MM
            const cpfNorm = normalizeDigits(cob.diarista.cpf) || cob.diaristaId
            const valorNum = Number(cob.valor)

            // Chave 1: mesmo CPF + mesma dataServico
            const k1 = `${cpfNorm}__${dateStr}`
            if (!cpfDataMap.has(k1)) cpfDataMap.set(k1, [])
            cpfDataMap.get(k1)!.push(cob)

            // Chave 2: mesmo posto + mesmo valor + mesma dataServico
            const k2 = `${cob.postoId}__${valorNum.toFixed(2)}__${dateStr}`
            if (!postoValorDataMap.has(k2)) postoValorDataMap.set(k2, [])
            postoValorDataMap.get(k2)!.push(cob)

            // Chave 3: frequência mensal por CPF
            const k3 = `${cpfNorm}__${mesStr}`
            if (!freqMensalMap.has(k3)) {
                freqMensalMap.set(k3, {
                    diaristaId: cob.diarista.id,
                    nome: cob.diarista.nome,
                    cpf: cob.diarista.cpf || null,
                    mes: mesStr,
                    quantidadeDiarias: 0,
                    valorTotal: 0,
                    postosSet: new Set<string>(),
                    datasSet: new Set<string>(),
                    diariasIds: []
                })
            }
            const entry = freqMensalMap.get(k3)!
            entry.quantidadeDiarias += 1
            entry.valorTotal = Math.round((entry.valorTotal + valorNum) * 100) / 100
            entry.postosSet.add(cob.posto.nome)
            entry.datasSet.add(dateStr)
            entry.diariasIds.push(cob.id)
        }

        const duplicidadesMesmoCpfMesmaData = Array.from(cpfDataMap.values())
            .filter((group) => group.length > 1)
            .map((group) => ({
                tipo: "MESMO_CPF_MESMA_DATA",
                dataServico: toDateOnlyString(group[0].data),
                prestador: {
                    id: group[0].diarista.id,
                    nome: group[0].diarista.nome,
                    cpf: group[0].diarista.cpf || null
                },
                quantidade: group.length,
                valorTotalGrupo: Math.round(group.reduce((acc, g) => acc + Number(g.valor), 0) * 100) / 100,
                ocorrencias: group.map((g) => ({
                    id: g.id,
                    status: g.status,
                    statusNormalizado: getStatusNormalizado(g.status),
                    valor: Number(g.valor),
                    posto: g.posto.nome,
                    empresa: g.empresa?.nome || null,
                    motivo: g.motivo?.descricao || null,
                    contaAzulId: g.contaAzulPayableId || null
                }))
            }))

        const duplicidadesMesmoPostoMesmoValor = Array.from(postoValorDataMap.values())
            .filter((group) => group.length > 1)
            .map((group) => ({
                tipo: "MESMO_POSTO_MESMO_VALOR_MESMA_DATA",
                dataServico: toDateOnlyString(group[0].data),
                posto: {
                    id: group[0].posto.id,
                    nome: group[0].posto.nome
                },
                valorUnitario: Number(group[0].valor),
                quantidade: group.length,
                ocorrencias: group.map((g) => ({
                    id: g.id,
                    status: g.status,
                    statusNormalizado: getStatusNormalizado(g.status),
                    prestadorId: g.diarista.id,
                    prestadorNome: g.diarista.nome,
                    prestadorCpf: g.diarista.cpf || null,
                    motivo: g.motivo?.descricao || null,
                    contaAzulId: g.contaAzulPayableId || null
                }))
            }))

        const frequenciaMensalPorCpf = Array.from(freqMensalMap.values())
            .map((e) => {
                const diasDistintos = e.datasSet.size
                const nivelAlerta =
                    e.quantidadeDiarias >= 15
                        ? "CRITICO"
                        : e.quantidadeDiarias >= 10
                            ? "ATENCAO"
                            : "OK"
                return {
                    diaristaId: e.diaristaId,
                    nome: e.nome,
                    cpf: e.cpf,
                    mes: e.mes,
                    quantidadeDiarias: e.quantidadeDiarias,
                    diasDistintosTrabalhados: diasDistintos,
                    valorTotal: e.valorTotal,
                    postosDistintos: Array.from(e.postosSet),
                    datasTrabalhadas: Array.from(e.datasSet).sort(),
                    alertaVinculoTrabalhista: e.quantidadeDiarias >= 10,
                    nivelAlerta,
                    diariasIds: e.diariasIds
                }
            })
            .sort((a, b) => b.quantidadeDiarias - a.quantidadeDiarias)

        return NextResponse.json({
            periodo: {
                startDate: toDateOnlyString(startDate),
                endDate: toDateOnlyString(endDate)
            },
            resumo: {
                totalDiariasAnalisadas: coberturas.length,
                totalDuplicidadesCpfData: duplicidadesMesmoCpfMesmaData.length,
                totalDuplicidadesPostoValorData: duplicidadesMesmoPostoMesmoValor.length,
                totalAlertasVinculoTrabalhista: frequenciaMensalPorCpf.filter(
                    (f) => f.alertaVinculoTrabalhista
                ).length
            },
            possiveisDuplicidades: {
                mesmoCpfMesmaData: duplicidadesMesmoCpfMesmaData,
                mesmoPostoMesmoValor: duplicidadesMesmoPostoMesmoValor
            },
            frequenciaMensalPorCpf
        })
    } catch (error: any) {
        console.error("[AGENT API] GET /api/agent/diarias/historico-auditoria error:", error)
        return NextResponse.json(
            { error: "Erro interno ao gerar histórico de auditoria.", details: error?.message },
            { status: 500 }
        )
    }
}
