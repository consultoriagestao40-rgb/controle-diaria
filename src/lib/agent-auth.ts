import { NextRequest, NextResponse } from "next/server"
import crypto from "crypto"
import { prisma } from "@/lib/prisma"
import { StatusCobertura } from "@prisma/client"

/**
 * Valida o header `x-api-key` contra `process.env.AGENT_API_KEY` usando
 * comparação em tempo constante (timing-safe).
 * Retorna `null` se autenticado com sucesso, ou uma `NextResponse` de erro.
 */
export function verifyAgentApiKey(req: NextRequest): NextResponse | null {
    const expectedKey = process.env.AGENT_API_KEY
    if (!expectedKey || expectedKey.trim().length === 0) {
        return NextResponse.json(
            { error: "AGENT_API_KEY não configurada no servidor." },
            { status: 500 }
        )
    }

    const providedKey = req.headers.get("x-api-key")
    if (!providedKey) {
        return NextResponse.json(
            { error: "Unauthorized: header x-api-key ausente." },
            { status: 401 }
        )
    }

    const expectedBuf = Buffer.from(expectedKey.trim(), "utf8")
    const providedBuf = Buffer.from(providedKey.trim(), "utf8")

    if (
        expectedBuf.length !== providedBuf.length ||
        !crypto.timingSafeEqual(expectedBuf, providedBuf)
    ) {
        return NextResponse.json(
            { error: "Unauthorized: x-api-key inválida." },
            { status: 401 }
        )
    }

    return null
}

/**
 * Remove caracteres não numéricos de CPF/CNPJ para comparação normalizada.
 */
export function normalizeDigits(value?: string | null): string {
    if (!value) return ""
    return value.replace(/\D/g, "")
}

/**
 * Infere o tipo de chave Pix a partir do formato da string cadastrada.
 */
export function inferTipoChavePix(chavePix?: string | null): string | null {
    if (!chavePix) return null
    const trimmed = chavePix.trim()
    if (!trimmed) return null

    if (trimmed.includes("@")) return "EMAIL"
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed)) {
        return "ALEATORIA"
    }

    const digits = trimmed.replace(/\D/g, "")
    if (trimmed.startsWith("+") && digits.length >= 10 && digits.length <= 15) {
        return "TELEFONE"
    }
    if (digits.length === 14) return "CNPJ"
    if (digits.length === 11) {
        // Se tem formatação de CPF (ex: 000.000.000-00) -> CPF; se tem parênteses -> TELEFONE
        if (trimmed.includes("(") || trimmed.includes(")")) return "TELEFONE"
        return "CPF"
    }
    if (digits.length === 10) return "TELEFONE"

    return "OUTRO"
}

/**
 * Mapeia o status real do banco (StatusCobertura) para o nível pendente esperado pelo agente.
 */
export function getNivelPendente(status: StatusCobertura | string): "N1" | "N2" | "CONCLUIDO" {
    if (status === "PENDENTE" || status === "AJUSTE") return "N1"
    if (status === "APROVADO_N1") return "N2"
    return "CONCLUIDO"
}

/**
 * Mapeia o status real do banco para o rótulo normalizado da API do agente.
 */
export function getStatusNormalizado(status: StatusCobertura | string): string {
    switch (status) {
        case "PENDENTE":
            return "PENDENTE_N1"
        case "APROVADO_N1":
            return "PENDENTE_N2"
        case "APROVADO":
            return "APROVADA"
        case "REPROVADO":
            return "REPROVADA"
        case "PAGO":
            return "PAGA"
        case "AJUSTE":
            return "AJUSTE"
        case "CANCELADO":
            return "CANCELADA"
        default:
            return String(status)
    }
}

/**
 * Converte o parâmetro `status` da query string (múltiplos separados por vírgula)
 * para uma lista de valores reais do enum `StatusCobertura`.
 * Retorna `null` quando `TODOS` ou vazio (sem filtro de status).
 */
export function parseStatusFilter(statusParam: string | null): StatusCobertura[] | null {
    if (!statusParam || !statusParam.trim()) return null

    const tokens = statusParam
        .split(",")
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean)

    if (tokens.length === 0 || tokens.includes("TODOS") || tokens.includes("ALL")) {
        return null
    }

    const mapped = new Set<StatusCobertura>()
    for (const token of tokens) {
        switch (token) {
            case "PENDENTE_N1":
            case "PENDENTE":
                mapped.add("PENDENTE")
                break
            case "PENDENTE_N2":
            case "APROVADO_N1":
                mapped.add("APROVADO_N1")
                break
            case "APROVADA":
            case "APROVADO":
                mapped.add("APROVADO")
                break
            case "REPROVADA":
            case "REPROVADO":
                mapped.add("REPROVADO")
                break
            case "PAGA":
            case "PAGO":
                mapped.add("PAGO")
                break
            case "AJUSTE":
                mapped.add("AJUSTE")
                break
            case "CANCELADA":
            case "CANCELADO":
                mapped.add("CANCELADO")
                break
        }
    }

    return mapped.size > 0 ? Array.from(mapped) : null
}

/**
 * Formata uma data para YYYY-MM-DD (UTC).
 */
export function toDateOnlyString(date: Date | string | null | undefined): string | null {
    if (!date) return null
    const d = date instanceof Date ? date : new Date(date)
    if (isNaN(d.getTime())) return null
    return d.toISOString().slice(0, 10)
}

/**
 * Resolve um usuário interno (preferencialmente ADMIN ativo) para registrar
 * `usuarioId` / `aprovadorN1Id` / `aprovadorId` nas ações executadas pelo agente.
 */
export async function resolveAgentActorUserId(aprovadorNome?: string): Promise<string> {
    if (aprovadorNome) {
        const firstWord = aprovadorNome.trim().split(/[\s(]+/)[0]
        if (firstWord && firstWord.length >= 3) {
            const matchedUser = await prisma.user.findFirst({
                where: {
                    ativo: true,
                    role: { in: ["ADMIN", "APROVADOR_N2", "APROVADOR", "APROVADOR_N1"] },
                    nome: { contains: firstWord, mode: "insensitive" }
                },
                select: { id: true }
            })
            if (matchedUser) return matchedUser.id
        }
    }

    const adminUser = await prisma.user.findFirst({
        where: { ativo: true, role: "ADMIN" },
        orderBy: { createdAt: "asc" },
        select: { id: true }
    })
    if (adminUser) return adminUser.id

    const anyApprover = await prisma.user.findFirst({
        where: { ativo: true, role: { in: ["APROVADOR_N2", "APROVADOR", "APROVADOR_N1"] } },
        orderBy: { createdAt: "asc" },
        select: { id: true }
    })
    if (anyApprover) return anyApprover.id

    const anyUser = await prisma.user.findFirst({
        orderBy: { createdAt: "asc" },
        select: { id: true }
    })
    if (!anyUser) {
        throw new Error("Nenhum usuário encontrado na tabela User para registrar auditoria do agente.")
    }
    return anyUser.id
}
