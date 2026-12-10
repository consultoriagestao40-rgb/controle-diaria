import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import {
    verifyAgentApiKey,
    parseStatusFilter,
    getNivelPendente,
    getStatusNormalizado,
    inferTipoChavePix,
    normalizeDigits,
    toDateOnlyString
} from "@/lib/agent-auth"

function formatCpfMask(digits: string): string | null {
    if (digits.length !== 11) return null
    return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`
}

function formatCnpjMask(digits: string): string | null {
    if (digits.length !== 14) return null
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`
}

export async function GET(req: NextRequest) {
    const authError = verifyAgentApiKey(req)
    if (authError) return authError

    try {
        const { searchParams } = new URL(req.url)

        const statusParam = searchParams.get("status")
        const startDateParam = searchParams.get("startDate")
        const endDateParam = searchParams.get("endDate")
        const dateFieldParam = searchParams.get("dateField") // "data" (padrão) ou "createdAt"
        const empresaParam = searchParams.get("empresa")
        const cnpjParam = searchParams.get("cnpj")
        const postoParam = searchParams.get("posto")
        const contratoIdParam = searchParams.get("contratoId")
        const cpfParam = searchParams.get("cpf")
        const limitParam = searchParams.get("limit")

        // Limite: padrão 200, máx 500
        let limit = 200
        if (limitParam) {
            const parsed = parseInt(limitParam, 10)
            if (!isNaN(parsed) && parsed > 0) {
                limit = Math.min(parsed, 500)
            }
        }

        const where: any = {}

        // 1. Filtro de Status (aceita múltiplos separados por vírgula)
        const statuses = parseStatusFilter(statusParam)
        if (statuses && statuses.length > 0) {
            where.status = { in: statuses }
        }

        // 2. Filtro de Período (YYYY-MM-DD)
        if (startDateParam || endDateParam) {
            const targetDateField = dateFieldParam === "createdAt" ? "createdAt" : "data"
            const dateFilter: any = {}

            if (startDateParam) {
                const start = new Date(`${startDateParam}T00:00:00.000Z`)
                if (!isNaN(start.getTime())) {
                    dateFilter.gte = start
                }
            }
            if (endDateParam) {
                const end = new Date(`${endDateParam}T23:59:59.999Z`)
                if (!isNaN(end.getTime())) {
                    dateFilter.lte = end
                }
            }

            if (Object.keys(dateFilter).length > 0) {
                where[targetDateField] = dateFilter
            }
        }

        // 3. Filtro de Empresa / CNPJ
        if (empresaParam || cnpjParam) {
            const empresaConditions: any[] = []
            if (empresaParam) {
                empresaConditions.push(
                    { id: empresaParam },
                    { nome: { contains: empresaParam, mode: "insensitive" } }
                )
                const empDigits = normalizeDigits(empresaParam)
                if (empDigits.length >= 8) {
                    const masked = formatCnpjMask(empDigits)
                    empresaConditions.push({ cnpj: { contains: empDigits } })
                    if (masked) empresaConditions.push({ cnpj: masked })
                }
            }
            if (cnpjParam) {
                const cnpjDigits = normalizeDigits(cnpjParam)
                const masked = formatCnpjMask(cnpjDigits)
                empresaConditions.push({ cnpj: { contains: cnpjParam.trim() } })
                if (cnpjDigits) empresaConditions.push({ cnpj: { contains: cnpjDigits } })
                if (masked) empresaConditions.push({ cnpj: masked })
            }
            where.empresa = { OR: empresaConditions }
        }

        // 4. Filtro de Posto / contratoId
        if (postoParam || contratoIdParam) {
            const postoConditions: any[] = []
            if (postoParam) {
                postoConditions.push(
                    { id: postoParam },
                    { nome: { contains: postoParam, mode: "insensitive" } },
                    { centroCustoContaAzulId: postoParam }
                )
            }
            if (contratoIdParam) {
                postoConditions.push(
                    { id: contratoIdParam },
                    { centroCustoContaAzulId: contratoIdParam }
                )
            }
            where.posto = { OR: postoConditions }
        }

        // 5. Filtro de CPF do prestador/diarista
        if (cpfParam) {
            const cpfDigits = normalizeDigits(cpfParam)
            const maskedCpf = formatCpfMask(cpfDigits)
            const cpfConditions: any[] = [{ cpf: { contains: cpfParam.trim() } }]
            if (cpfDigits) cpfConditions.push({ cpf: { contains: cpfDigits } })
            if (maskedCpf) cpfConditions.push({ cpf: maskedCpf })
            where.diarista = { OR: cpfConditions }
        }

        const coberturas = await prisma.cobertura.findMany({
            where,
            include: {
                empresa: true,
                posto: true,
                diarista: true,
                reserva: true,
                motivo: true,
                cargaHoraria: true,
                meioPagamentoSolicitado: true,
                meioPagamentoEfetivado: true,
                supervisor: {
                    select: { id: true, nome: true, email: true, role: true, cargo: true }
                },
                aprovadorN1: {
                    select: { id: true, nome: true, email: true, role: true }
                },
                aprovador: {
                    select: { id: true, nome: true, email: true, role: true }
                },
                financeiro: {
                    select: { id: true, nome: true, email: true, role: true }
                },
                ponto: true,
                anexos: {
                    where: { ativo: true },
                    orderBy: { auditUpload: "asc" }
                },
                historico: {
                    include: {
                        usuario: {
                            select: { id: true, nome: true, email: true, role: true }
                        }
                    },
                    orderBy: { data: "asc" }
                }
            },
            orderBy: [{ data: "desc" }, { createdAt: "desc" }],
            take: limit
        })

        const items = coberturas.map((item) => {
            const valorNum = Number(item.valor)
            const lastContaAzulFailure = [...item.historico]
                .reverse()
                .find((h) => h.observacao && h.observacao.includes("[Conta Azul Falha]"))

            const postoPayload = {
                id: item.posto.id,
                nome: item.posto.nome,
                centroCustoId: item.posto.centroCustoContaAzulId || null,
                centroCustoNome: item.posto.centroCustoContaAzulNome || null,
                latitude: item.posto.latitude,
                longitude: item.posto.longitude,
                raioMetros: item.posto.raioMetros
            }

            const pontoPayload = item.ponto
                ? {
                    id: item.ponto.id,
                    status: item.ponto.status,
                    checkInAt: item.ponto.checkInAt ? item.ponto.checkInAt.toISOString() : null,
                    checkInLat: item.ponto.checkInLat,
                    checkInLng: item.ponto.checkInLng,
                    checkInFoto: item.ponto.checkInFoto || null,
                    checkOutAt: item.ponto.checkOutAt ? item.ponto.checkOutAt.toISOString() : null,
                    checkOutLat: item.ponto.checkOutLat,
                    checkOutLng: item.ponto.checkOutLng,
                    checkOutFoto: item.ponto.checkOutFoto || null,
                    observacao: item.ponto.observacao || null
                }
                : null

            return {
                id: item.id,
                codigo: null,
                status: item.status,
                statusNormalizado: getStatusNormalizado(item.status),
                nivelPendente: getNivelPendente(item.status),
                dataCriacao: item.createdAt.toISOString(),
                dataAtualizacao: item.updatedAt.toISOString(),
                dataServico: toDateOnlyString(item.data),
                dataServicoIso: item.data.toISOString(),
                dataPagamentoPrevista: item.dataVencimento ? item.dataVencimento.toISOString() : null,
                dataPagamentoEfetiva: item.dataPagamento ? item.dataPagamento.toISOString() : null,
                valor: valorNum,
                quantidadeDiarias: 1,
                valorUnitario: valorNum,
                cargaHoraria: item.cargaHoraria?.descricao || null,
                horaInicio: item.horaInicio || null,
                horaFim: item.horaFim || null,
                categoriaFinanceira: item.categoriaFinanceira || null,
                faturado: item.faturado,
                meioPagamentoSolicitado: item.meioPagamentoSolicitado?.descricao || null,
                meioPagamentoEfetivado: item.meioPagamentoEfetivado?.descricao || null,
                empresa: item.empresa
                    ? {
                        id: item.empresa.id,
                        nome: item.empresa.nome,
                        cnpj: item.empresa.cnpj || null
                    }
                    : null,
                posto: postoPayload,
                contrato: postoPayload,
                solicitante: {
                    id: item.supervisor.id,
                    nome: item.supervisor.nome,
                    email: item.supervisor.email,
                    perfil: item.supervisor.role,
                    cargo: item.supervisor.cargo || null
                },
                prestador: {
                    id: item.diarista.id,
                    nome: item.diarista.nome,
                    cpf: item.diarista.cpf || null,
                    email: item.diarista.email || null,
                    telefone: item.diarista.telefone || null,
                    tipoChavePix: inferTipoChavePix(item.diarista.chavePix),
                    chavePix: item.diarista.chavePix || null,
                    titularChavePix: null,
                    ativo: item.diarista.ativo
                },
                motivo: item.motivo?.descricao || null,
                tipoDiaria: item.motivo?.descricao || null,
                colaboradorCoberto: item.reserva
                    ? {
                        id: item.reserva.id,
                        nome: item.reserva.nome,
                        cpf: item.reserva.cpf || null
                    }
                    : null,
                observacoes: item.observacao || null,
                observacaoSupervisor: item.observacao || null,
                parecerN1: item.justificativaAprovacaoN1 || null,
                parecerN2: item.justificativaAprovacaoN2 || null,
                ajusteSolicitado: item.ajusteSolicitado || null,
                respostaAjuste: item.respostaAjuste || null,
                justificativaReprovacao: item.justificativaReprovacao || null,
                pontoGPS: pontoPayload,
                ponto: pontoPayload,
                anexos: item.anexos.map((a) => ({
                    id: a.id,
                    nome: a.nomeOriginal,
                    url: a.url,
                    tipo: a.tipo,
                    tamanho: a.tamanho,
                    dataUpload: a.auditUpload.toISOString()
                })),
                aprovacaoN1: item.aprovadorN1 || item.dataAprovacaoN1
                    ? {
                        aprovadorId: item.aprovadorN1?.id || item.aprovadorN1Id,
                        aprovadorNome: item.aprovadorN1?.nome || null,
                        aprovadorEmail: item.aprovadorN1?.email || null,
                        data: item.dataAprovacaoN1 ? item.dataAprovacaoN1.toISOString() : null,
                        comentario: item.justificativaAprovacaoN1 || null
                    }
                    : null,
                aprovacaoN2: item.aprovador || item.dataAprovacao
                    ? {
                        aprovadorId: item.aprovador?.id || item.aprovadorId,
                        aprovadorNome: item.aprovador?.nome || null,
                        aprovadorEmail: item.aprovador?.email || null,
                        data: item.dataAprovacao ? item.dataAprovacao.toISOString() : null,
                        comentario: item.justificativaAprovacaoN2 || null
                    }
                    : null,
                historicoAprovacoes: item.historico.map((h) => ({
                    id: h.id,
                    deStatus: h.deStatus,
                    paraStatus: h.paraStatus,
                    usuarioId: h.usuarioId,
                    usuarioNome: h.usuario?.nome || null,
                    usuarioEmail: h.usuario?.email || null,
                    usuarioPerfil: h.usuario?.role || null,
                    data: h.data.toISOString(),
                    comentario: h.observacao || null
                })),
                integracaoContaAzul: {
                    enviado: Boolean(item.contaAzulPayableId),
                    contaAzulId: item.contaAzulPayableId || null,
                    statusIntegracao: item.contaAzulStatus || null,
                    sincronizadoEm: item.contaAzulSyncedAt ? item.contaAzulSyncedAt.toISOString() : null,
                    comprovanteUrl: item.contaAzulReceiptUrl || null,
                    erroIntegracao: !item.contaAzulPayableId && lastContaAzulFailure
                        ? lastContaAzulFailure.observacao
                        : null
                }
            }
        })

        return NextResponse.json({
            total: items.length,
            limit,
            filtrosAplicados: {
                status: statusParam || "TODOS",
                startDate: startDateParam || null,
                endDate: endDateParam || null,
                empresa: empresaParam || null,
                cnpj: cnpjParam || null,
                posto: postoParam || null,
                contratoId: contratoIdParam || null,
                cpf: cpfParam || null
            },
            diarias: items
        })
    } catch (error: any) {
        console.error("[AGENT API] GET /api/agent/diarias error:", error)
        return NextResponse.json(
            { error: "Erro interno ao consultar diárias.", details: error?.message },
            { status: 500 }
        )
    }
}
