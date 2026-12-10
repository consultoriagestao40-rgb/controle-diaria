import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { verifyAgentApiKey, inferTipoChavePix } from "@/lib/agent-auth"

export async function GET(req: NextRequest) {
    const authError = verifyAgentApiKey(req)
    if (authError) return authError

    try {
        const [empresas, postos, prestadores, motivos, cargasHorarias] = await Promise.all([
            prisma.empresa.findMany({
                include: {
                    contaAzulConfig: {
                        select: {
                            ativo: true,
                            autoCriarAoAprovar: true,
                            accessToken: true,
                            centroCustoPadraoId: true,
                            centroCustoPadraoNome: true,
                            categoriaDiariaCoberturaNome: true,
                            categoriaDiariaServicoVendidoNome: true
                        }
                    }
                },
                orderBy: { nome: "asc" }
            }),
            prisma.posto.findMany({
                select: {
                    id: true,
                    nome: true,
                    ativo: true,
                    latitude: true,
                    longitude: true,
                    raioMetros: true,
                    centroCustoContaAzulId: true,
                    centroCustoContaAzulNome: true
                },
                orderBy: { nome: "asc" }
            }),
            prisma.diarista.findMany({
                select: {
                    id: true,
                    nome: true,
                    cpf: true,
                    chavePix: true,
                    telefone: true,
                    email: true,
                    ativo: true
                },
                orderBy: { nome: "asc" }
            }),
            prisma.motivo.findMany({
                select: { id: true, descricao: true, ativo: true },
                orderBy: { descricao: "asc" }
            }),
            prisma.cargaHoraria.findMany({
                select: { id: true, descricao: true, ativo: true },
                orderBy: { descricao: "asc" }
            })
        ])

        return NextResponse.json({
            geradoEm: new Date().toISOString(),
            totais: {
                empresas: empresas.length,
                postos: postos.length,
                prestadores: prestadores.length,
                motivos: motivos.length
            },
            empresas: empresas.map((e) => ({
                id: e.id,
                nome: e.nome,
                cnpj: e.cnpj || null,
                ativo: e.ativo,
                contaAzulConfigurado: Boolean(
                    e.contaAzulConfig?.ativo && e.contaAzulConfig?.accessToken
                ),
                autoCriarContaAzul: Boolean(e.contaAzulConfig?.autoCriarAoAprovar),
                centroCustoPadraoId: e.contaAzulConfig?.centroCustoPadraoId || null,
                centroCustoPadraoNome: e.contaAzulConfig?.centroCustoPadraoNome || null
            })),
            postos: postos.map((p) => ({
                id: p.id,
                nome: p.nome,
                ativo: p.ativo,
                centroCustoId: p.centroCustoContaAzulId || null,
                centroCustoNome: p.centroCustoContaAzulNome || null,
                latitude: p.latitude,
                longitude: p.longitude,
                raioMetros: p.raioMetros,
                valorTetoPadrao: null // Não há coluna de valor-teto na tabela Posto no schema atual
            })),
            prestadores: prestadores.map((d) => ({
                id: d.id,
                nome: d.nome,
                cpf: d.cpf || null,
                tipoChavePix: inferTipoChavePix(d.chavePix),
                chavePix: d.chavePix || null,
                telefone: d.telefone || null,
                email: d.email || null,
                ativo: d.ativo
            })),
            motivos,
            cargasHorarias
        })
    } catch (error: any) {
        console.error("[AGENT API] GET /api/agent/referencias error:", error)
        return NextResponse.json(
            { error: "Erro interno ao carregar referências.", details: error?.message },
            { status: 500 }
        )
    }
}
