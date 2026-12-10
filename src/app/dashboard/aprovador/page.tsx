"use client"

import { useState, useEffect, useMemo } from "react"
import { CheckCircle, XCircle, AlertTriangle, Loader2, Calendar, MapPin, User, FileText, Search, Clock, X, Edit3, Check, DollarSign } from "lucide-react"
import { Button } from "@/components/ui/button"
import { format } from "date-fns"
import { ptBR } from "date-fns/locale"
import { cn, formatCurrency } from "@/lib/utils"
import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { toast } from "sonner"
import { Input } from "@/components/ui/input"
import { DatePicker } from "@/components/ui/date-picker"
import {
    Dialog,
    DialogContent,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogDescription,
    DialogClose
} from "@/components/ui/dialog"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"

interface Item {
    id: string
    data: string
    status: string
    posto: { nome: string }
    diarista: { nome: string }
    ponto?: {
        id: string
        status: string
        checkInAt: string
        checkInLat: number | null
        checkInLng: number | null
        checkOutAt: string | null
        checkOutLat: number | null
        checkOutLng: number | null
        observacao?: string | null
    } | null
    motivo: { descricao: string }
    reserva: { nome: string }
    cargaHoraria: { descricao: string }
    valor: string | number
    supervisor: { nome: string }
    observacao?: string
    diariasNoMes?: number
    faltasNoMes?: number
    meioPagamentoSolicitado?: { descricao: string }
    empresa?: { nome: string }
    createdAt?: string
    aprovadorN1?: { nome: string }
    justificativaAprovacaoN1?: string
}

const formatDateToBr = (dateStr: string) => {
    if (!dateStr) return ""
    const [year, month, day] = dateStr.split("-")
    if (!year || !month || !day) return dateStr
    return `${day}/${month}/${year}`
}

export default function ApproverDashboard() {
    const [items, setItems] = useState<Item[]>([])
    const [loading, setLoading] = useState(true)
    const [searchTerm, setSearchTerm] = useState("")
    const [startDate, setStartDate] = useState("")
    const [endDate, setEndDate] = useState("")

    const [selectedEmpresa, setSelectedEmpresa] = useState("ALL")
    const [optionsEmpresas, setOptionsEmpresas] = useState<{ id: string; nome: string }[]>([])
    const [selectedMotivo, setSelectedMotivo] = useState("ALL")
    const [optionsMotivos, setOptionsMotivos] = useState<{ id: string; descricao: string }[]>([])

    const [userRole, setUserRole] = useState("")

    useEffect(() => {
        fetchItems()
        fetch("/api/auth/session").then(res => res.json()).then((session: any) => {
            if (session?.user?.role) {
                setUserRole(session.user.role)
            }
        }).catch(() => { })

        fetch("/api/admin/options").then(res => {
            if (res.ok) return res.json()
            return null
        }).then(data => {
            if (data?.empresas) {
                setOptionsEmpresas(data.empresas)
            }
            if (data?.motivos) {
                setOptionsMotivos(data.motivos)
            }
        }).catch(() => { })
    }, [])

    const empresaList = useMemo(() => {
        const map = new Map<string, string>()
        optionsEmpresas.forEach(e => {
            if (e.id && e.nome) map.set(e.id, e.nome)
        })
        items.forEach(item => {
            if (item.empresa?.nome) {
                const id = (item.empresa as any).id || item.empresa.nome
                if (!map.has(id)) {
                    map.set(id, item.empresa.nome)
                }
            }
        })
        return Array.from(map.entries()).map(([id, nome]) => ({ id, nome })).sort((a, b) => a.nome.localeCompare(b.nome))
    }, [optionsEmpresas, items])

    const motivoList = useMemo(() => {
        const map = new Map<string, string>()
        optionsMotivos.forEach(m => {
            if (m.descricao) {
                map.set(m.descricao, m.descricao)
            }
        })
        items.forEach(item => {
            if (item.motivo?.descricao && !map.has(item.motivo.descricao)) {
                map.set(item.motivo.descricao, item.motivo.descricao)
            }
        })
        return Array.from(map.values()).sort((a, b) => a.localeCompare(b))
    }, [optionsMotivos, items])

    const fetchItems = async () => {
        try {
            const res = await fetch("/api/approver/items")
            if (!res.ok) throw new Error()
            const data = await res.json()
            setItems(data)
        } catch {
            toast.error("Erro ao carregar pendências")
        } finally {
            setLoading(false)
        }
    }

    const filteredItems = useMemo(() => {
        const term = searchTerm.toLowerCase()
        return items.filter(item => {
            const matchesSearch = (
                item.posto.nome.toLowerCase().includes(term) ||
                item.diarista.nome.toLowerCase().includes(term) ||
                item.supervisor.nome.toLowerCase().includes(term) ||
                item.reserva?.nome?.toLowerCase().includes(term) ||
                item.motivo.descricao.toLowerCase().includes(term) ||
                (item.empresa?.nome && item.empresa.nome.toLowerCase().includes(term))
            )

            if (!matchesSearch) return false

            if (selectedEmpresa !== "ALL") {
                if (selectedEmpresa === "SEM_EMPRESA") {
                    if (item.empresa?.nome) return false
                } else {
                    const empId = (item.empresa as any)?.id || item.empresa?.nome
                    if (empId !== selectedEmpresa && item.empresa?.nome !== selectedEmpresa) {
                        return false
                    }
                }
            }

            if (selectedMotivo !== "ALL") {
                if (item.motivo?.descricao !== selectedMotivo) {
                    return false
                }
            }

            if (startDate || endDate) {
                let itemDateStr = ""
                if (item.data) {
                    try {
                        const d = new Date(item.data)
                        if (!isNaN(d.getTime())) {
                            const y = d.getFullYear()
                            const m = String(d.getMonth() + 1).padStart(2, '0')
                            const day = String(d.getDate()).padStart(2, '0')
                            itemDateStr = `${y}-${m}-${day}`
                        } else {
                            itemDateStr = item.data.split('T')[0]
                        }
                    } catch {
                        itemDateStr = item.data.split('T')[0]
                    }
                }

                if (startDate && itemDateStr < startDate) return false
                if (endDate && itemDateStr > endDate) return false
            }

            return true
        })
    }, [items, searchTerm, selectedEmpresa, selectedMotivo, startDate, endDate])

    // Action State
    const [selectedItem, setSelectedItem] = useState<Item | null>(null)
    const [detailItem, setDetailItem] = useState<Item | null>(null)
    const [actionType, setActionType] = useState<'APROVAR' | 'REPROVAR' | 'AJUSTE' | null>(null)
    const [justificativa, setJustificativa] = useState("")
    const [processing, setProcessing] = useState(false)

    // Value Adjustment State (Permite ao aprovador N2/N1/Admin ajustar o valor do plantão)
    const [editValor, setEditValor] = useState<string>("")
    const [isEditingDetailValor, setIsEditingDetailValor] = useState(false)
    const [savingDetailValor, setSavingDetailValor] = useState(false)
    const [ajusteAprovacaoMode, setAjusteAprovacaoMode] = useState<'DIRETO' | 'DEVOLVER'>('DIRETO')

    // Sincroniza o valor a ser editado quando o modal de detalhe é aberto
    useEffect(() => {
        if (detailItem) {
            setEditValor(String(detailItem.valor))
            setIsEditingDetailValor(false)
        }
    }, [detailItem?.id])

    // Grouping State
    const [groupBy, setGroupBy] = useState<'NONE' | 'DIARISTA' | 'POSTO' | 'EMPRESA' | 'RESERVA' | 'MOTIVO'>('NONE')
    const [selectedGroup, setSelectedGroup] = useState<{ type: string; name: string; items: Item[] } | null>(null)
    const [selectedItemIdsForBatch, setSelectedItemIdsForBatch] = useState<string[]>([])
    const [batchItemsToApprove, setBatchItemsToApprove] = useState<Item[] | null>(null)

    // Sync open group items when the main items list changes
    useEffect(() => {
        if (selectedGroup && items.length > 0) {
            const updatedItems = items.filter(newItem => 
                selectedGroup.items.some(oldItem => oldItem.id === newItem.id)
            )
            if (updatedItems.length === 0) {
                setSelectedGroup(null)
                setSelectedItemIdsForBatch([])
            } else {
                setSelectedGroup(prev => prev ? { ...prev, items: updatedItems } : null)
                setSelectedItemIdsForBatch(prev => prev.filter(id => updatedItems.some(i => i.id === id)))
            }
        }
    }, [items])

    const handleQuickApprove = async (item: Item, e: React.MouseEvent) => {
        e.stopPropagation()
        openActionDialog(item, 'APROVAR', e)
    }

    const openActionDialog = (item: Item, type: 'APROVAR' | 'REPROVAR' | 'AJUSTE', e: React.MouseEvent) => {
        e.stopPropagation()
        setSelectedItem(item)
        setActionType(type)
        setJustificativa("")
        setEditValor(String(item.valor))
        setAjusteAprovacaoMode('DIRETO')
    }

    const submitAction = async (id: string, acao: string, justif?: string, novoValor?: number) => {
        setProcessing(true)
        try {
            const payload: any = { id, acao, justificativa: justif }
            if (novoValor !== undefined && !isNaN(novoValor) && novoValor >= 0) {
                payload.novoValor = novoValor
            }
            const res = await fetch("/api/approver/items", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload)
            })
            if (!res.ok) {
                const errText = await res.text()
                throw new Error(errText || "Erro ao processar ação")
            }

            if (novoValor !== undefined && selectedItem && Math.abs(novoValor - Number(selectedItem.valor)) > 0.009) {
                toast.success(`Aprovado com valor ajustado para ${formatCurrency(novoValor)}!`)
            } else {
                toast.success(`Sucesso: ${acao}`)
            }
            setSelectedItem(null)
            fetchItems() // Refresh list
        } catch (error: any) {
            toast.error(error.message || "Erro ao processar ação")
        } finally {
            setProcessing(false)
        }
    }

    const handleSaveDetailValor = async () => {
        if (!detailItem) return
        const valNum = Number(editValor)
        if (editValor === "" || isNaN(valNum) || valNum < 0) {
            toast.error("Informe um valor numérico válido (R$ 0,00 ou maior)")
            return
        }

        setSavingDetailValor(true)
        try {
            const res = await fetch("/api/approver/items", {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    id: detailItem.id,
                    valor: valNum,
                    justificativa: "Ajuste manual de valor via painel do aprovador"
                })
            })
            if (!res.ok) {
                const err = await res.text()
                throw new Error(err || "Falha ao ajustar valor")
            }

            toast.success(`Valor atualizado para ${formatCurrency(valNum)} com sucesso!`)
            setDetailItem(prev => prev ? { ...prev, valor: valNum } : null)
            setIsEditingDetailValor(false)
            fetchItems()
        } catch (error: any) {
            toast.error(error.message || "Erro ao atualizar valor")
        } finally {
            setSavingDetailValor(false)
        }
    }

    const submitBatchAction = async (justif?: string) => {
        if (!batchItemsToApprove || batchItemsToApprove.length === 0) return
        setProcessing(true)

        try {
            const res = await fetch("/api/approver/batch", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    ids: batchItemsToApprove.map(i => i.id),
                    acao: 'APROVAR',
                    justificativa: justif
                })
            })

            if (!res.ok) throw new Error()
            const data = await res.json()

            if (data.payablesCreated && data.payablesCreated > 0) {
                toast.success(`${data.processedCount} diárias aprovadas! (${data.payablesCreated} lote(s) consolidado(s) no Conta Azul com rateio)`)
            } else if (data.contaAzulErrors && data.contaAzulErrors.length > 0) {
                toast.warning(`${data.processedCount} diárias aprovadas no sistema, porém o Conta Azul não sincronizou: ${data.contaAzulErrors[0]}`)
            } else {
                toast.success(`${data.processedCount} itens aprovados com sucesso!`)
            }
        } catch {
            toast.error("Erro ao processar aprovação em lote.")
        } finally {
            setBatchItemsToApprove(null)
            setSelectedGroup(null)
            setSelectedItemIdsForBatch([])
            fetchItems()
            setProcessing(false)
        }
    }

    const toggleItemSelection = (id: string) => {
        setSelectedItemIdsForBatch(prev =>
            prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
        )
    }

    const toggleAllItems = () => {
        if (!selectedGroup) return
        if (selectedItemIdsForBatch.length === selectedGroup.items.length) {
            setSelectedItemIdsForBatch([])
        } else {
            setSelectedItemIdsForBatch(selectedGroup.items.map(i => i.id))
        }
    }

    const getGroupedItems = () => {
        if (groupBy === 'NONE') return []

        const groups: { [key: string]: Item[] } = {}

        filteredItems.forEach(item => {
            let key = ""
            if (groupBy === 'DIARISTA') {
                key = item.diarista.nome
            } else if (groupBy === 'POSTO') {
                key = item.posto.nome
            } else if (groupBy === 'EMPRESA') {
                key = item.empresa?.nome || 'Sem Empresa'
            } else if (groupBy === 'RESERVA') {
                key = item.reserva?.nome || 'Vaga em Aberto'
            } else if (groupBy === 'MOTIVO') {
                key = item.motivo.descricao
            }

            if (!groups[key]) {
                groups[key] = []
            }
            groups[key].push(item)
        })

        return Object.entries(groups).map(([name, groupItems]) => {
            const totalVal = groupItems.reduce((acc, item) => acc + Number(item.valor), 0)
            return {
                name,
                items: groupItems,
                count: groupItems.length,
                totalValue: totalVal
            }
        }).sort((a, b) => b.totalValue - a.totalValue)
    }

    const groupedItems = getGroupedItems()

    const getGroupIcon = () => {
        if (groupBy === 'DIARISTA') return <User className="h-4 w-4 text-blue-500" />
        if (groupBy === 'POSTO') return <MapPin className="h-4 w-4 text-primary" />
        if (groupBy === 'EMPRESA') return <FileText className="h-4 w-4 text-indigo-500" />
        if (groupBy === 'RESERVA') return <User className="h-4 w-4 text-purple-500" />
        if (groupBy === 'MOTIVO') return <FileText className="h-4 w-4 text-slate-500" />
        return <User className="h-4 w-4 text-slate-500" />
    }

    const getGroupTypeLabel = () => {
        if (groupBy === 'DIARISTA') return "Diarista"
        if (groupBy === 'POSTO') return "Posto de Trabalho"
        if (groupBy === 'EMPRESA') return "Empresa (Grupo)"
        if (groupBy === 'RESERVA') return "Quem Faltou"
        if (groupBy === 'MOTIVO') return "Motivo"
        return ""
    }

    const getStatusCircleIcon = (status: string) => {
        const iconMap: any = {
            'PENDENTE': <Clock className="h-4 w-4 text-slate-400 animate-pulse" />,
            'APROVADO_N1': <CheckCircle className="h-4 w-4 text-yellow-500 animate-pulse" />,
            'APROVADO': <CheckCircle className="h-4 w-4 text-green-500" />,
            'REPROVADO': <XCircle className="h-4 w-4 text-red-500" />,
        }
        const bgMap: any = {
            'PENDENTE': 'bg-slate-50 border-slate-200/60',
            'APROVADO_N1': 'bg-yellow-50 border-yellow-100',
            'APROVADO': 'bg-green-50 border-green-100',
            'REPROVADO': 'bg-red-50 border-red-100',
        }
        return (
            <div className={`h-10 w-10 rounded-2xl flex items-center justify-center shrink-0 ${bgMap[status] || 'bg-slate-50 border-slate-100'} border`}>
                {iconMap[status] || <Clock className="h-4 w-4 text-slate-400" />}
            </div>
        )
    }

    const getStatusTextLabel = (status: string, aprovadorN1Name?: string) => {
        if (status === 'APROVADO_N1') {
            const name = aprovadorN1Name ? aprovadorN1Name.trim().split(/\s+/)[0] : 'N1'
            const formattedName = name.charAt(0).toUpperCase() + name.slice(1).toLowerCase()
            return `Aprovado: ${formattedName}`
        }
        const map: any = {
            'PENDENTE': 'PENDENTE',
            'APROVADO': 'APROVADO',
            'REPROVADO': 'REPROVADO',
        }
        return map[status] || status
    }

    const getStatusTextColorClass = (status: string) => {
        const map: any = {
            'PENDENTE': 'text-slate-500',
            'APROVADO_N1': 'text-yellow-600',
            'APROVADO': 'text-green-600',
            'REPROVADO': 'text-red-600',
        }
        return map[status] || 'text-slate-400'
    }

    return (
        <div className="space-y-4 md:space-y-6 pb-24 md:pb-32 px-1 md:px-0">
            {/* Header section / Banner Dark */}
            <div className="relative -mt-4 -mx-5 md:mt-0 md:mx-0 p-6 md:p-0 bg-slate-950 md:bg-transparent text-white md:text-slate-900 border-b md:border-none border-emerald-500/20 overflow-hidden shadow-lg md:shadow-none flex flex-col lg:flex-row justify-between items-start lg:items-end gap-4 md:gap-6">
                {/* Glows for App View */}
                <div className="absolute top-0 right-0 w-64 h-64 bg-emerald-500/10 rounded-full blur-3xl -z-10 md:hidden" />
                <div className="absolute bottom-0 left-0 w-64 h-64 bg-teal-500/10 rounded-full blur-3xl -z-10 md:hidden" />
                
                <div className="space-y-1">
                    <h1 className="text-2xl sm:text-3xl md:text-4xl font-black tracking-tighter flex flex-wrap items-center gap-x-3 gap-y-1 leading-tight text-white md:text-slate-900">
                        Controle de <span className="text-emerald-400 md:text-primary italic">Aprovação</span>
                    </h1>
                    <p className="text-emerald-500/60 md:text-slate-400 font-bold uppercase tracking-[0.3em] text-[10px] mt-1 md:mt-0">
                        Análise e validação de plantões
                    </p>
                </div>
                {!loading && (
                    <>
                        {/* Mobile Compact Total Bar */}
                        <div className="flex md:hidden items-center justify-between bg-white/10 backdrop-blur-sm px-3.5 py-2.5 rounded-xl border border-white/10 w-full shadow-2xs">
                            <span className="text-[9px] font-black text-emerald-400/80 uppercase tracking-wider">Total sob análise</span>
                            <span className="text-sm font-black text-white tracking-tight">
                                {formatCurrency(filteredItems.reduce((acc: number, item: Item) => acc + Number(item.valor), 0))}
                            </span>
                        </div>

                        {/* Desktop Premium Metric Card */}
                        <div className="hidden md:flex items-center gap-4 bg-white/50 backdrop-blur-sm p-4 rounded-2xl border border-white/50 shadow-sm shrink-0">
                            <div className="text-right">
                                <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest leading-none">Total sob análise</span>
                                <div className="text-3xl font-black text-slate-900 tracking-tighter mt-1">
                                    {formatCurrency(filteredItems.reduce((acc: number, item: Item) => acc + Number(item.valor), 0))}
                                </div>
                            </div>
                            <div className="h-10 w-0.5 bg-slate-200 rounded-full" />
                            <div className="bg-primary/5 p-2.5 rounded-xl">
                                <CheckCircle className="h-5 w-5 text-primary" />
                            </div>
                        </div>
                    </>
                )}
            </div>

            {/* Filters Area */}
            <div className="space-y-2 md:space-y-3">
                <div className="flex flex-col gap-2.5 lg:flex-row lg:items-end w-full px-1">
                    {/* Search */}
                    <div className="relative group flex-1 min-w-[200px] space-y-1 md:space-y-1.5">
                        <label className="text-[9px] md:text-[10px] font-black text-slate-400 uppercase tracking-wider ml-1">Filtro de busca</label>
                        <div className="relative">
                            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 md:h-5 md:w-5 text-slate-400 group-focus-within:text-primary transition-colors" />
                            <Input
                                placeholder="Buscar posto, diarista, colaborador..."
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                className="h-10 md:h-12 pl-10 md:pl-12 bg-white border border-slate-200 hover:border-slate-300 shadow-xs rounded-xl focus:ring-2 focus:ring-primary/10 focus:border-primary transition-all font-semibold text-xs md:text-sm text-slate-700 placeholder:text-slate-300"
                            />
                        </div>
                    </div>

                    {/* Filtro Empresa */}
                    <div className="space-y-1 md:space-y-1.5 w-full sm:w-48 lg:w-52 shrink-0">
                        <label className="text-[9px] md:text-[10px] font-black text-slate-400 uppercase tracking-wider ml-1">Empresa (Grupo)</label>
                        <select
                            value={selectedEmpresa}
                            onChange={(e) => {
                                setSelectedEmpresa(e.target.value)
                                setSelectedGroup(null)
                            }}
                            className="h-10 md:h-12 bg-white border border-slate-200 hover:border-slate-300 shadow-xs rounded-xl px-3 focus:ring-2 focus:ring-primary/10 focus:border-primary transition-all font-semibold text-xs md:text-sm text-slate-700 w-full outline-none appearance-none cursor-pointer"
                            style={{ backgroundImage: `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><polyline points='6 9 12 15 18 9'></polyline></svg>")`, backgroundPosition: 'right 12px center', backgroundRepeat: 'no-repeat', backgroundSize: '16px' }}
                        >
                            <option value="ALL">Todas as Empresas</option>
                            {empresaList.map((emp) => (
                                <option key={emp.id} value={emp.id}>{emp.nome}</option>
                            ))}
                            <option value="SEM_EMPRESA">Sem Empresa</option>
                        </select>
                    </div>

                    {/* Filtro Motivo */}
                    <div className="space-y-1 md:space-y-1.5 w-full sm:w-44 lg:w-48 shrink-0">
                        <label className="text-[9px] md:text-[10px] font-black text-slate-400 uppercase tracking-wider ml-1">Motivo</label>
                        <select
                            value={selectedMotivo}
                            onChange={(e) => {
                                setSelectedMotivo(e.target.value)
                                setSelectedGroup(null)
                            }}
                            className="h-10 md:h-12 bg-white border border-slate-200 hover:border-slate-300 shadow-xs rounded-xl px-3 focus:ring-2 focus:ring-primary/10 focus:border-primary transition-all font-semibold text-xs md:text-sm text-slate-700 w-full outline-none appearance-none cursor-pointer"
                            style={{ backgroundImage: `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><polyline points='6 9 12 15 18 9'></polyline></svg>")`, backgroundPosition: 'right 12px center', backgroundRepeat: 'no-repeat', backgroundSize: '16px' }}
                        >
                            <option value="ALL">Todos os Motivos</option>
                            {motivoList.map((motivoNome) => (
                                <option key={motivoNome} value={motivoNome}>{motivoNome}</option>
                            ))}
                        </select>
                    </div>

                    {/* Datas lado a lado no celular, juntas ocupando o espaço restante no desktop */}
                    <div className="grid grid-cols-2 gap-2 sm:flex sm:gap-3 shrink-0">
                        {/* Data Início */}
                        <div className="space-y-1 md:space-y-1.5 w-full sm:w-36 md:w-40">
                            <label className="text-[9px] md:text-[10px] font-black text-slate-400 uppercase tracking-wider ml-1">Período (Início)</label>
                            <DatePicker
                                value={startDate}
                                onChange={setStartDate}
                                placeholder="dd/mm/aaaa"
                            />
                        </div>

                        {/* Data Fim */}
                        <div className="space-y-1 md:space-y-1.5 w-full sm:w-36 md:w-40">
                            <label className="text-[9px] md:text-[10px] font-black text-slate-400 uppercase tracking-wider ml-1">Período (Término)</label>
                            <DatePicker
                                value={endDate}
                                onChange={setEndDate}
                                placeholder="dd/mm/aaaa"
                            />
                        </div>
                    </div>

                    {/* Agrupar por */}
                    <div className="space-y-1 md:space-y-1.5 w-full sm:w-52 shrink-0">
                        <label className="text-[9px] md:text-[10px] font-black text-slate-400 uppercase tracking-wider ml-1">Visualização (Agrupar)</label>
                        <select
                            value={groupBy}
                            onChange={(e: any) => {
                                setGroupBy(e.target.value)
                                setSelectedGroup(null)
                            }}
                            className="h-10 md:h-12 bg-white border border-slate-200 hover:border-slate-300 shadow-xs rounded-xl px-3 focus:ring-2 focus:ring-primary/10 focus:border-primary transition-all font-semibold text-xs md:text-sm text-slate-700 w-full outline-none appearance-none cursor-pointer"
                            style={{ backgroundImage: `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><polyline points='6 9 12 15 18 9'></polyline></svg>")`, backgroundPosition: 'right 12px center', backgroundRepeat: 'no-repeat', backgroundSize: '16px' }}
                        >
                            <option value="NONE">Sem Agrupamento (Padrão)</option>
                            <option value="DIARISTA">Agrupar por Diarista</option>
                            <option value="POSTO">Agrupar por Posto de Trabalho</option>
                            <option value="EMPRESA">Agrupar por Empresa (Grupo)</option>
                            <option value="RESERVA">Agrupar por Quem Faltou</option>
                            <option value="MOTIVO">Agrupar por Motivo</option>
                        </select>
                    </div>
                </div>

                {(searchTerm || startDate || endDate || groupBy !== 'NONE' || selectedEmpresa !== 'ALL' || selectedMotivo !== 'ALL') && (
                    <div className="flex justify-start gap-2 px-1">
                        <Button
                            variant="ghost"
                            onClick={() => {
                                setSearchTerm("")
                                setStartDate("")
                                setEndDate("")
                                setSelectedEmpresa("ALL")
                                setSelectedMotivo("ALL")
                                setGroupBy("NONE")
                                setSelectedGroup(null)
                            }}
                            className="text-[10px] text-slate-500 hover:text-primary font-bold uppercase tracking-wider h-8 rounded-lg px-3 bg-slate-100 hover:bg-slate-200/50 transition-all cursor-pointer"
                        >
                            Limpar Filtros & Agrupamentos
                        </Button>
                    </div>
                )}
            </div>

            {loading ? (
                <div className="flex justify-center p-8"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>
            ) : filteredItems.length === 0 ? (
                <Card className="bg-slate-50 border-dashed py-10 rounded-2xl">
                    <div className="text-center text-slate-400 font-bold uppercase tracking-widest text-xs py-8">
                        {searchTerm || startDate || endDate ? "Nenhum resultado para a busca." : "Nenhuma pendência encontrada."}
                    </div>
                </Card>
            ) : groupBy !== 'NONE' ? (
                <>
                    {/* Desktop Grouped Table View */}
                    <div className="hidden md:block bg-white rounded-3xl border border-slate-100 shadow-sm overflow-hidden">
                        <table className="w-full text-left border-collapse">
                            <thead>
                                <tr className="border-b border-slate-100 bg-slate-50/50 text-[10px] font-black text-slate-400 uppercase tracking-widest">
                                    <th className="py-4.5 px-6">{getGroupTypeLabel()}</th>
                                    <th className="py-4.5 px-6 text-center">Qtd. Plantões</th>
                                    <th className="py-4.5 px-6 text-right">Valor Acumulado</th>
                                    <th className="py-4.5 px-6 text-right">Ação</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100/60">
                                {groupedItems.map(group => (
                                    <tr
                                        key={group.name}
                                        onClick={() => {
                                            setSelectedGroup({ type: getGroupTypeLabel(), name: group.name, items: group.items })
                                            setSelectedItemIdsForBatch(group.items.map(i => i.id)) // select all by default
                                        }}
                                        className="hover:bg-slate-50/80 active:bg-slate-100/50 transition-all cursor-pointer text-sm text-slate-700"
                                    >
                                        <td className="py-4.5 px-6">
                                            <div className="flex items-center gap-3">
                                                <div className="bg-slate-50 p-2 rounded-xl border border-slate-100">
                                                    {getGroupIcon()}
                                                </div>
                                                <span className="font-bold text-slate-900 text-sm">
                                                    {group.name}
                                                </span>
                                            </div>
                                        </td>
                                        <td className="py-4.5 px-6 text-center">
                                            <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 text-xs font-bold">
                                                {group.count} {group.count === 1 ? 'plantão' : 'plantões'}
                                            </span>
                                        </td>
                                        <td className="py-4.5 px-6 text-right">
                                            <span className="font-black text-slate-900 tracking-tight text-base">
                                                {formatCurrency(group.totalValue)}
                                            </span>
                                        </td>
                                        <td className="py-4.5 px-6 text-right">
                                            <Button
                                                variant="ghost"
                                                className="text-xs font-black uppercase tracking-wider text-primary hover:text-primary hover:bg-primary/5"
                                            >
                                                Abrir Extrato
                                            </Button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    {/* Mobile Grouped Feed View */}
                    <div className="block md:hidden space-y-3 mx-1">
                        {groupedItems.map(group => (
                            <div
                                key={group.name}
                                onClick={() => {
                                    setSelectedGroup({ type: getGroupTypeLabel(), name: group.name, items: group.items })
                                    setSelectedItemIdsForBatch(group.items.map(i => i.id)) // select all by default
                                }}
                                className="bg-white p-4.5 rounded-2xl border border-slate-100 shadow-xs hover:bg-slate-50/50 active:bg-slate-50 transition-all cursor-pointer flex justify-between items-center"
                            >
                                <div className="space-y-1.5 min-w-0">
                                    <div className="flex items-center gap-2">
                                        {getGroupIcon()}
                                        <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest block">
                                            {getGroupTypeLabel()}
                                        </span>
                                    </div>
                                    <h4 className="font-bold text-slate-900 text-sm truncate">{group.name}</h4>
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-slate-50 text-slate-600 text-[10px] font-bold border border-slate-100">
                                        {group.count} {group.count === 1 ? 'plantão' : 'plantões'}
                                    </span>
                                </div>
                                <div className="text-right shrink-0 ml-3 space-y-1">
                                    <span className="font-black text-slate-900 text-base tracking-tight block">
                                        {formatCurrency(group.totalValue)}
                                    </span>
                                    <span className="text-[9px] font-black text-primary uppercase tracking-widest block">
                                        Extrato &rarr;
                                    </span>
                                </div>
                            </div>
                        ))}
                    </div>
                </>
            ) : (
                <>
                    {/* Desktop Table View */}
                    <div className="hidden md:block bg-white rounded-3xl border border-slate-100 shadow-sm overflow-hidden">
                        <table className="w-full text-left border-collapse">
                            <thead>
                                <tr className="border-b border-slate-100 bg-slate-50/50 text-[10px] font-black text-slate-400 uppercase tracking-widest">
                                    <th className="py-4.5 px-6">Data</th>
                                    <th className="py-4.5 px-6">Posto de Trabalho</th>
                                    <th className="py-4.5 px-6">Quem Faltou</th>
                                    <th className="py-4.5 px-6">Quem Cobriu</th>
                                    <th className="py-4.5 px-6">Ponto (GPS)</th>
                                    <th className="py-4.5 px-6 text-right">Valor</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100/60">
                                {filteredItems.map(item => (
                                    <tr
                                        key={item.id}
                                        onClick={() => setDetailItem(item)}
                                        className="hover:bg-slate-50/80 active:bg-slate-100/50 transition-all cursor-pointer text-sm text-slate-700"
                                    >
                                        <td className="py-4.5 px-6">
                                            <div className="flex items-center gap-2">
                                                <Calendar className="h-4 w-4 text-slate-400 shrink-0" />
                                                <span className="font-semibold text-slate-700">
                                                    {new Date(item.data).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })}
                                                </span>
                                            </div>
                                        </td>
                                        <td className="py-4.5 px-6">
                                            <div className="space-y-0.5">
                                                <div className="font-bold text-slate-900 flex items-center gap-1.5">
                                                    <MapPin className="h-3.5 w-3.5 text-primary/70 shrink-0" />
                                                    {item.posto.nome}
                                                </div>
                                                {item.empresa?.nome && (
                                                    <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider block pl-5">
                                                        {item.empresa.nome}
                                                    </span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="py-4.5 px-6">
                                            {item.reserva?.nome ? (
                                                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-purple-50 text-purple-700 border border-purple-100 text-[11px] font-bold">
                                                    <span className="h-1.5 w-1.5 rounded-full bg-purple-500 shrink-0" />
                                                    {item.reserva.nome}
                                                </div>
                                            ) : (
                                                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-100 text-[11px] font-bold">
                                                    <span className="h-1.5 w-1.5 rounded-full bg-rose-500 shrink-0" />
                                                    Vaga em Aberto
                                                </div>
                                            )}
                                        </td>
                                        <td className="py-4.5 px-6">
                                            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-100 text-[11px] font-bold">
                                                <User className="h-3.5 w-3.5 text-blue-500 shrink-0" />
                                                {item.diarista.nome}
                                            </div>
                                        </td>
                                        <td className="py-4.5 px-6">
                                            {item.ponto ? (
                                                <div className="flex flex-col text-xs font-mono">
                                                    <span className="text-emerald-600 font-bold">
                                                        ✅ In: {new Date(item.ponto.checkInAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                                                    </span>
                                                    {item.ponto.checkOutAt ? (
                                                        <span className="text-rose-600 font-bold">
                                                            🏁 Out: {new Date(item.ponto.checkOutAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                                                        </span>
                                                    ) : (
                                                        <span className="text-amber-600 font-bold text-[10px]">Em serviço</span>
                                                    )}
                                                </div>
                                            ) : (
                                                <span className="text-xs text-slate-400 italic">Sem ponto</span>
                                            )}
                                        </td>
                                        <td className="py-4.5 px-6 text-right">
                                            <span className="font-black text-slate-900 tracking-tight text-base">
                                                {formatCurrency(item.valor)}
                                            </span>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    {/* Mobile Extrato List View */}
                    <div className="block md:hidden bg-white rounded-3xl border border-slate-100 shadow-xs overflow-hidden mx-1">
                        {filteredItems.map((item, idx) => (
                            <div
                                key={item.id}
                                onClick={() => setDetailItem(item)}
                                className={`flex items-center justify-between p-4 hover:bg-slate-50/50 active:bg-slate-50 transition-all cursor-pointer ${idx !== filteredItems.length - 1 ? 'border-b border-slate-100/80' : ''}`}
                            >
                                <div className="flex items-center gap-3.5 min-w-0">
                                    {/* Círculo do Status */}
                                    {getStatusCircleIcon(item.status)}
                                    
                                    <div className="min-w-0 space-y-0.5">
                                        <p className="text-xs font-bold text-slate-900 truncate tracking-tight">{item.posto.nome}</p>
                                        <p className="text-[9px] text-slate-400 font-black uppercase tracking-wider truncate">
                                            {item.diarista.nome} &bull; {new Date(item.data).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).toUpperCase()}
                                        </p>
                                    </div>
                                </div>

                                <div className="text-right shrink-0 ml-3 flex flex-col items-end gap-1">
                                    <p className="text-xs font-black text-slate-900 tracking-tight">
                                        {formatCurrency(item.valor)}
                                    </p>
                                    <span className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[8px] font-black tracking-wider border ${
                                        item.status === 'PENDENTE' ? 'bg-slate-50 border-slate-200/60 text-slate-500' :
                                        item.status === 'APROVADO_N1' ? 'bg-yellow-50 border-yellow-100 text-yellow-600' :
                                        item.status === 'APROVADO' ? 'bg-green-50 border-green-100 text-green-600' :
                                        'bg-red-50 border-red-100 text-red-600'
                                    }`}>
                                        {getStatusTextLabel(item.status, item.aprovadorN1?.nome)}
                                    </span>
                                </div>
                            </div>
                        ))}
                    </div>
                </>
            )}

            {/* Dialog for Reject/Adjust/Approve */}
            <Dialog open={!!selectedItem || !!batchItemsToApprove} onOpenChange={(open) => {
                if (!open) {
                    setSelectedItem(null)
                    setBatchItemsToApprove(null)
                }
            }}>
                <DialogContent className="max-w-md rounded-2xl border-none shadow-2xl bg-white">
                    <DialogHeader>
                        <DialogTitle className="font-bold text-slate-900">
                            {batchItemsToApprove
                                ? `Aprovar em Lote (${batchItemsToApprove.length} itens)`
                                : (actionType === 'REPROVAR' ? 'Reprovar Cobertura' : actionType === 'APROVAR' ? `Aprovar Cobertura (${userRole === 'APROVADOR_N1' ? 'N1' : 'N2'})` : 'Solicitar Ajuste / Corrigir Valor')
                            }
                        </DialogTitle>
                        <DialogDescription className="text-slate-500 font-medium text-xs">
                            {batchItemsToApprove
                                ? `Insira a justificativa/parecer que será aplicado a todas as ${batchItemsToApprove.length} coberturas selecionadas.`
                                : (actionType === 'REPROVAR'
                                    ? 'Justifique a reprovação. O item será cancelado.'
                                    : actionType === 'APROVAR'
                                        ? 'Verifique o valor e insira o parecer/justificativa para prosseguir com a aprovação.'
                                        : 'Escolha se deseja ajustar o valor e aprovar agora ou devolver ao supervisor.')
                            }
                        </DialogDescription>
                    </DialogHeader>

                    {/* SELEÇÃO DO TIPO DE AJUSTE (Quando clicado em "Ajuste") */}
                    {actionType === 'AJUSTE' && selectedItem && (
                        <div className="grid grid-cols-2 gap-2 bg-slate-100 p-1 rounded-xl">
                            <button
                                type="button"
                                onClick={() => setAjusteAprovacaoMode('DIRETO')}
                                className={`py-2 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer text-center ${
                                    ajusteAprovacaoMode === 'DIRETO'
                                        ? 'bg-white text-emerald-800 shadow-sm border border-slate-200'
                                        : 'text-slate-600 hover:text-slate-900'
                                }`}
                            >
                                Ajustar Valor & Aprovar
                            </button>
                            <button
                                type="button"
                                onClick={() => setAjusteAprovacaoMode('DEVOLVER')}
                                className={`py-2 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer text-center ${
                                    ajusteAprovacaoMode === 'DEVOLVER'
                                        ? 'bg-white text-orange-800 shadow-sm border border-slate-200'
                                        : 'text-slate-600 hover:text-slate-900'
                                }`}
                            >
                                Devolver ao Supervisor
                            </button>
                        </div>
                    )}

                    {/* CAMPO DE VALOR APROVADO (quando APROVAR ou AJUSTE DIRETO) */}
                    {selectedItem && (actionType === 'APROVAR' || (actionType === 'AJUSTE' && ajusteAprovacaoMode === 'DIRETO')) && (
                        <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/90 space-y-2.5">
                            <div className="flex items-center justify-between">
                                <Label className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                                    <DollarSign className="w-3.5 h-3.5 text-emerald-600" />
                                    Valor a ser Aprovado (R$)
                                </Label>
                                {Number(editValor) !== Number(selectedItem.valor) && (
                                    <span className="text-[10px] font-black uppercase tracking-wider text-amber-800 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded-md shadow-xs animate-pulse">
                                        Valor Ajustado
                                    </span>
                                )}
                            </div>

                            <div className="flex items-center gap-2">
                                <div className="relative flex-1">
                                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-black text-slate-400">R$</span>
                                    <Input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        value={editValor}
                                        onChange={(e) => setEditValor(e.target.value)}
                                        className="pl-10 font-black text-slate-900 text-lg bg-white h-11 border-slate-300 focus:border-emerald-500 focus:ring-emerald-500/20"
                                        placeholder="0,00"
                                    />
                                </div>
                                {Number(editValor) !== Number(selectedItem.valor) && (
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => setEditValor(String(selectedItem.valor))}
                                        className="text-[11px] font-bold text-slate-500 hover:text-slate-700 h-11"
                                        title="Restaurar valor original"
                                    >
                                        Restaurar
                                    </Button>
                                )}
                            </div>

                            {Number(editValor) !== Number(selectedItem.valor) ? (
                                <div className="p-2.5 bg-amber-50 rounded-xl border border-amber-200 text-xs text-amber-900 space-y-0.5">
                                    <p className="font-bold flex items-center gap-1">
                                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                        Ajuste de Valor:
                                    </p>
                                    <p className="text-[11px] leading-relaxed">
                                        O valor original de <strong>{formatCurrency(selectedItem.valor)}</strong> será alterado para <strong>{formatCurrency(Number(editValor) || 0)}</strong>. Esse valor será registrado no contas a pagar do Conta Azul.
                                    </p>
                                </div>
                            ) : (
                                <p className="text-[11px] text-slate-500 font-medium">
                                    Valor atual: <strong>{formatCurrency(selectedItem.valor)}</strong>. Altere o campo acima se desejar aprovar um valor diferente.
                                </p>
                            )}
                        </div>
                    )}

                    <div className="py-2 space-y-1.5">
                        <Label className="text-xs font-semibold text-slate-500 ml-1">
                            {actionType === 'REPROVAR' ? 'Motivo da Reprovação' : (actionType === 'AJUSTE' && ajusteAprovacaoMode === 'DEVOLVER') ? 'O que o Supervisor deve corrigir?' : 'Parecer / Justificativa da Aprovação'}
                        </Label>
                        <Textarea
                            value={justificativa}
                            onChange={e => setJustificativa(e.target.value)}
                            placeholder="Digite aqui..."
                            className="bg-white border border-slate-200 rounded-xl px-4 py-3 focus:ring-2 focus:ring-primary/10 focus:border-primary transition-all text-sm font-semibold text-slate-700 min-h-[90px]"
                        />
                    </div>

                    <DialogFooter className="flex flex-col-reverse sm:flex-row gap-2 w-full mt-4">
                        <Button
                            variant="ghost"
                            onClick={() => {
                                if (batchItemsToApprove) {
                                    setBatchItemsToApprove(null)
                                } else {
                                    setDetailItem(selectedItem) // Reopen detail modal
                                    setSelectedItem(null)
                                }
                            }}
                            className="w-full sm:w-auto"
                        >
                            Cancelar
                        </Button>
                        <Button
                            variant={(actionType === 'REPROVAR' && !batchItemsToApprove) ? 'destructive' : (actionType === 'AJUSTE' && ajusteAprovacaoMode === 'DEVOLVER') ? 'outline' : 'default'}
                            onClick={() => {
                                if (batchItemsToApprove) {
                                    submitBatchAction(justificativa)
                                } else if (selectedItem) {
                                    if (actionType === 'AJUSTE' && ajusteAprovacaoMode === 'DIRETO') {
                                        submitAction(selectedItem.id, 'APROVAR', justificativa, Number(editValor))
                                    } else if (actionType === 'APROVAR') {
                                        submitAction(selectedItem.id, 'APROVAR', justificativa, Number(editValor))
                                    } else {
                                        submitAction(selectedItem.id, actionType!, justificativa)
                                    }
                                }
                            }}
                            disabled={
                                processing || 
                                !justificativa.trim() || 
                                (!batchItemsToApprove && (actionType === 'APROVAR' || (actionType === 'AJUSTE' && ajusteAprovacaoMode === 'DIRETO')) && (editValor === "" || isNaN(Number(editValor)) || Number(editValor) < 0))
                            }
                            className={cn(
                                "w-full sm:w-auto cursor-pointer font-bold",
                                (actionType === 'APROVAR' || (actionType === 'AJUSTE' && ajusteAprovacaoMode === 'DIRETO') || !!batchItemsToApprove) && "bg-emerald-600 hover:bg-emerald-700 text-white"
                            )}
                        >
                            {processing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                            {batchItemsToApprove
                                ? `Aprovar Selecionados (${batchItemsToApprove.length})`
                                : actionType === 'AJUSTE' && ajusteAprovacaoMode === 'DIRETO'
                                    ? (selectedItem && Number(editValor) !== Number(selectedItem.valor) ? 'Ajustar Valor & Aprovar' : 'Confirmar Aprovação')
                                    : actionType === 'APROVAR' && selectedItem && Number(editValor) !== Number(selectedItem.valor)
                                        ? 'Aprovar com Ajuste'
                                        : 'Confirmar'
                            }
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Detail Modal */}
            <Dialog open={!!detailItem} onOpenChange={(open) => !open && setDetailItem(null)}>
                <DialogContent showCloseButton={false} className="max-w-2xl rounded-3xl border-none shadow-2xl max-h-[92vh] flex flex-col p-0 overflow-hidden bg-slate-50">
                    <DialogHeader className="px-6 pt-6 pb-4 border-b border-slate-100/60 shrink-0 text-left bg-white relative">
                        <div className="pr-10">
                            <DialogTitle className="font-black text-xl text-slate-900 tracking-tight">Detalhes do Lançamento</DialogTitle>
                            <DialogDescription className="text-slate-400 font-bold uppercase tracking-[0.2em] text-[9px] mt-0.5">Informações completas do plantão sob análise</DialogDescription>
                        </div>
                        <DialogClose className="text-slate-400 hover:text-slate-600 rounded-lg p-1.5 hover:bg-slate-100 transition-all cursor-pointer shrink-0 absolute top-5 right-5">
                            <X className="h-5 w-5" />
                        </DialogClose>
                    </DialogHeader>
                    {detailItem && (
                        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5 scrollbar-none bg-slate-50">
                            {/* Top Premium Banner */}
                            <div className="bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 p-5 rounded-2xl border border-slate-700/30 text-white flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-lg shadow-slate-900/5">
                                <div className="space-y-1">
                                    <div className="flex items-center gap-2">
                                        <Calendar className="h-4 w-4 text-primary/75" />
                                        <span className="text-[10px] font-black text-slate-300 uppercase tracking-widest">Data do Plantão</span>
                                    </div>
                                    <span className="text-lg font-black tracking-tight block">
                                        {format(new Date(detailItem.data), "dd 'de' MMMM 'de' yyyy", { locale: ptBR })}
                                    </span>
                                </div>
                                <div className="bg-emerald-500/10 border border-emerald-500/20 px-4 py-2.5 rounded-xl text-left sm:text-right w-full sm:w-auto shrink-0 flex flex-col justify-center items-start sm:items-end">
                                    <div className="flex items-center gap-2 justify-between w-full sm:w-auto mb-0.5">
                                        <span className="text-[9px] font-black text-emerald-400 uppercase tracking-widest block">Valor do Reembolso</span>
                                        {!isEditingDetailValor && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setEditValor(String(detailItem.valor))
                                                    setIsEditingDetailValor(true)
                                                }}
                                                className="text-[10px] font-bold text-emerald-300 hover:text-white bg-emerald-500/20 hover:bg-emerald-500/30 px-2 py-0.5 rounded flex items-center gap-1 transition-all cursor-pointer"
                                                title="Ajustar valor do plantão"
                                            >
                                                <Edit3 className="w-3 h-3" />
                                                Editar Valor
                                            </button>
                                        )}
                                    </div>

                                    {isEditingDetailValor ? (
                                        <div className="flex flex-col sm:items-end gap-1.5 w-full mt-1">
                                            <div className="flex items-center gap-1.5 bg-slate-900 border border-emerald-400/60 rounded-lg px-2.5 py-1 shadow-inner">
                                                <span className="text-xs font-bold text-emerald-400">R$</span>
                                                <input
                                                    type="number"
                                                    step="0.01"
                                                    min="0"
                                                    value={editValor}
                                                    onChange={(e) => setEditValor(e.target.value)}
                                                    className="w-24 text-right bg-transparent text-white font-black text-sm focus:outline-none"
                                                    autoFocus
                                                />
                                            </div>
                                            <div className="flex items-center gap-1.5">
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setEditValor(String(detailItem.valor))
                                                        setIsEditingDetailValor(false)
                                                    }}
                                                    disabled={savingDetailValor}
                                                    className="text-[10px] font-bold text-slate-400 hover:text-slate-200 px-2 py-0.5 rounded cursor-pointer"
                                                >
                                                    Cancelar
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={handleSaveDetailValor}
                                                    disabled={savingDetailValor}
                                                    className="text-[10px] font-black uppercase text-emerald-950 bg-emerald-400 hover:bg-emerald-300 px-2.5 py-0.5 rounded flex items-center gap-1 cursor-pointer transition-all shadow-sm"
                                                >
                                                    {savingDetailValor ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                                                    Salvar
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        <span className="text-xl font-black text-emerald-400 tracking-tight">
                                            {formatCurrency(detailItem.valor)}
                                        </span>
                                    )}
                                </div>
                            </div>

                            {/* Info Grid (Local vs Escala) */}
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {/* Card 1: Local e Logística */}
                                <div className="bg-white p-4.5 rounded-2xl border border-slate-100 shadow-xs space-y-3.5">
                                    <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1.5 pb-2 border-b border-slate-100">
                                        <MapPin className="h-3.5 w-3.5 text-primary" />
                                        Local e Logística
                                    </h4>
                                    <div className="space-y-3">
                                        <div>
                                            <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">Posto de Trabalho</span>
                                            <span className="font-bold text-slate-800 text-sm">{detailItem.posto.nome}</span>
                                        </div>
                                        {detailItem.empresa?.nome && (
                                            <div>
                                                <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">Empresa / Grupo</span>
                                                <span className="font-bold text-slate-700 text-xs">{detailItem.empresa.nome}</span>
                                            </div>
                                        )}
                                        <div>
                                            <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">Carga Horária</span>
                                            <span className="font-bold text-slate-700 text-xs flex items-center gap-1.5 mt-0.5">
                                                <Clock className="h-3.5 w-3.5 text-slate-400" />
                                                {detailItem.cargaHoraria?.descricao || '-'}
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                {/* Card 2: Escala de Plantão */}
                                <div className="bg-white p-4.5 rounded-2xl border border-slate-100 shadow-xs space-y-3.5">
                                    <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1.5 pb-2 border-b border-slate-100">
                                        <User className="h-3.5 w-3.5 text-purple-600" />
                                        Escala de Plantão
                                    </h4>
                                    <div className="space-y-3">
                                        {/* Quem Faltou Container */}
                                        <div className="p-3 rounded-xl bg-purple-50/50 border border-purple-100/50">
                                            <span className="text-[9px] font-black text-purple-600/80 uppercase tracking-wider block mb-1">Quem Faltou</span>
                                            {detailItem.reserva?.nome ? (
                                                <span className="font-bold text-purple-950 text-sm block">
                                                    {detailItem.reserva.nome}
                                                </span>
                                            ) : (
                                                <span className="font-bold text-purple-900/60 text-sm italic block">
                                                    Vaga em Aberto
                                                </span>
                                            )}
                                        </div>

                                        {/* Quem Cobriu Container */}
                                        <div className="p-3 rounded-xl bg-blue-50/50 border border-blue-100/50">
                                            <span className="text-[9px] font-black text-blue-600/80 uppercase tracking-wider block mb-1">Quem Cobriu (Diarista)</span>
                                            <span className="font-bold text-blue-950 text-sm block">
                                                {detailItem.diarista.nome}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Card: Registro de Ponto GPS & Geolocalização (Presença Confirmada) */}
                            <div className="bg-white p-4.5 rounded-2xl border border-slate-100 shadow-xs space-y-3.5">
                                <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1.5 pb-2 border-b border-slate-100">
                                    <MapPin className="h-3.5 w-3.5 text-emerald-600" />
                                    Registro de Ponto GPS & Geolocalização (Presença Confirmada)
                                </h4>
                                {detailItem.ponto ? (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                        {/* Check-in Box */}
                                        <div className="p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-100 space-y-2">
                                            <span className="text-[9px] font-black text-emerald-700 uppercase tracking-wider block">✅ Horário de Check-in</span>
                                            <span className="font-bold text-slate-800 text-sm block font-mono">
                                                {new Date(detailItem.ponto.checkInAt).toLocaleDateString('pt-BR')} às {new Date(detailItem.ponto.checkInAt).toLocaleTimeString('pt-BR')}
                                            </span>

                                            {detailItem.ponto.checkInLat && detailItem.ponto.checkInLng ? (
                                                <a
                                                    href={`https://maps.google.com/?q=${detailItem.ponto.checkInLat},${detailItem.ponto.checkInLng}`}
                                                    target="_blank"
                                                    rel="noreferrer"
                                                    className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-800 hover:text-emerald-950 underline mt-1 bg-emerald-100/90 px-3 py-1.5 rounded-xl transition-all cursor-pointer shadow-xs"
                                                >
                                                    <MapPin className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                                                    <span>Ver no Mapa GPS ({detailItem.ponto.checkInLat.toFixed(5)}, {detailItem.ponto.checkInLng.toFixed(5)}) ↗</span>
                                                </a>
                                            ) : (
                                                <span className="text-[10px] text-slate-500 italic block mt-1">
                                                    📍 GPS não capturado (Dispositivo sem permissão)
                                                </span>
                                            )}
                                        </div>

                                        {/* Check-out Box */}
                                        <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                                            <span className="text-[9px] font-black text-slate-600 uppercase tracking-wider block">🏁 Horário de Check-out</span>
                                            {detailItem.ponto.checkOutAt ? (
                                                <>
                                                    <span className="font-bold text-slate-800 text-sm block font-mono">
                                                        {new Date(detailItem.ponto.checkOutAt).toLocaleDateString('pt-BR')} às {new Date(detailItem.ponto.checkOutAt).toLocaleTimeString('pt-BR')}
                                                    </span>
                                                    {detailItem.ponto.checkOutLat && detailItem.ponto.checkOutLng ? (
                                                        <a
                                                            href={`https://maps.google.com/?q=${detailItem.ponto.checkOutLat},${detailItem.ponto.checkOutLng}`}
                                                            target="_blank"
                                                            rel="noreferrer"
                                                            className="inline-flex items-center gap-1.5 text-[11px] font-bold text-blue-800 hover:text-blue-950 underline mt-1 bg-blue-100/90 px-3 py-1.5 rounded-xl transition-all cursor-pointer shadow-xs"
                                                        >
                                                            <MapPin className="h-3.5 w-3.5 text-blue-700 shrink-0" />
                                                            <span>Ver no Mapa GPS ({detailItem.ponto.checkOutLat.toFixed(5)}, {detailItem.ponto.checkOutLng.toFixed(5)}) ↗</span>
                                                        </a>
                                                    ) : (
                                                        <span className="text-[10px] text-emerald-600 font-bold block mt-1">Status: Concluído</span>
                                                    )}
                                                </>
                                            ) : (
                                                <span className="font-bold text-amber-600 text-xs block italic mt-1">
                                                    ⚠️ Plantão ainda em serviço (sem check-out registrado)
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                ) : (
                                    <div className="p-3.5 rounded-xl bg-amber-50/60 border border-amber-100 text-amber-800 text-xs flex items-center gap-2 font-medium">
                                        <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                                        <span>Atenção: Nenhum registro de ponto com GPS foi realizado pela diarista para este plantão.</span>
                                    </div>
                                )}
                            </div>

                            {/* Card 3: Fluxo e Pagamento */}
                            <div className="bg-white p-4.5 rounded-2xl border border-slate-100 shadow-xs space-y-3.5">
                                <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1.5 pb-2 border-b border-slate-100">
                                    <FileText className="h-3.5 w-3.5 text-slate-400" />
                                    Fluxo e Pagamento
                                </h4>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                    <div>
                                        <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">Motivo</span>
                                        <span className="font-bold text-slate-800 text-xs mt-0.5 block">{detailItem.motivo.descricao}</span>
                                    </div>
                                    <div>
                                        <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">Forma de Pagamento</span>
                                        <span className="font-bold text-slate-800 text-xs mt-0.5 block">{detailItem.meioPagamentoSolicitado?.descricao || '-'}</span>
                                    </div>
                                    <div>
                                        <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">Solicitado Por</span>
                                        <span className="font-bold text-slate-800 text-xs mt-0.5 block">{detailItem.supervisor.nome}</span>
                                    </div>
                                </div>
                            </div>

                            {/* Observação */}
                            {detailItem.observacao && (
                                <div className="bg-slate-50/50 p-4 rounded-2xl border border-slate-100/80 space-y-1">
                                    <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest block">Observação do Supervisor</span>
                                    <p className="text-sm text-slate-600 italic block">"{detailItem.observacao}"</p>
                                </div>
                            )}

                            {/* Parecer N1 */}
                            {detailItem.justificativaAprovacaoN1 && (
                                <div className="bg-blue-50/40 p-4 rounded-2xl border border-blue-100/60 space-y-1 text-blue-900">
                                    <span className="text-[9px] font-black text-blue-400 uppercase tracking-widest block">Parecer Aprovador N1 ({detailItem.aprovadorN1?.nome || 'N/A'})</span>
                                    <p className="text-sm text-blue-800 italic block">"{detailItem.justificativaAprovacaoN1}"</p>
                                </div>
                            )}

                            {/* Lançamento Date */}
                            {detailItem.createdAt && (
                                <div className="text-[9px] text-slate-400 font-bold uppercase tracking-wider text-right px-1">
                                    Lançado em: {new Date(detailItem.createdAt).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                                </div>
                            )}
                        </div>
                    )}
                    <DialogFooter className="px-5 py-4 border-t border-slate-100/60 bg-white shrink-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 w-full">
                        <Button 
                            variant="ghost" 
                            onClick={() => setDetailItem(null)} 
                            className="w-full sm:w-auto order-last sm:order-first font-bold uppercase tracking-wider text-[10px] text-slate-500 hover:bg-slate-100"
                        >
                            Fechar
                        </Button>
                        {detailItem && (
                            <div className="grid grid-cols-3 sm:flex sm:items-center gap-2 w-full sm:w-auto">
                                <Button
                                    variant="destructive"
                                    className="w-full sm:w-auto cursor-pointer text-[10px] sm:text-xs font-black uppercase tracking-wider"
                                    onClick={(e) => {
                                        openActionDialog(detailItem, 'REPROVAR', e)
                                        setDetailItem(null)
                                    }}
                                >
                                    <XCircle className="mr-1 h-3.5 w-3.5 hidden sm:inline" /> Reprovar
                                </Button>
                                <Button
                                    variant="outline"
                                    className="text-orange-600 border-orange-200 hover:bg-orange-50 w-full sm:w-auto cursor-pointer text-[10px] sm:text-xs font-black uppercase tracking-wider"
                                    onClick={(e) => {
                                        openActionDialog(detailItem, 'AJUSTE', e)
                                        setDetailItem(null)
                                    }}
                                >
                                    <AlertTriangle className="mr-1 h-3.5 w-3.5 hidden sm:inline" /> Ajuste
                                </Button>
                                <Button
                                    className="bg-emerald-600 hover:bg-emerald-700 text-white w-full sm:w-auto cursor-pointer text-[10px] sm:text-xs font-black uppercase tracking-wider"
                                    onClick={(e) => {
                                        openActionDialog(detailItem, 'APROVAR', e)
                                        setDetailItem(null)
                                    }}
                                >
                                    <CheckCircle className="mr-1 h-3.5 w-3.5 hidden sm:inline" /> Aprovar
                                </Button>
                            </div>
                        )}
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Group Extrato Modal */}
            <Dialog open={!!selectedGroup} onOpenChange={(open) => !open && setSelectedGroup(null)}>
                <DialogContent showCloseButton={false} className="max-w-3xl rounded-3xl border-none shadow-2xl max-h-[92vh] flex flex-col p-0 overflow-hidden bg-slate-50">
                    <DialogHeader className="px-6 pt-6 pb-4 border-b border-slate-100/60 shrink-0 text-left bg-white relative">
                        <div className="pr-10">
                            <DialogTitle className="font-black text-xl text-slate-900 tracking-tight">
                                Extrato - {selectedGroup?.name}
                            </DialogTitle>
                            <DialogDescription className="text-slate-400 font-bold uppercase tracking-[0.2em] text-[9px] mt-0.5">
                                Visualização agrupada por {selectedGroup?.type} • {selectedGroup?.items.length} diárias pendentes
                            </DialogDescription>
                        </div>
                        <DialogClose className="text-slate-400 hover:text-slate-600 rounded-lg p-1.5 hover:bg-slate-100 transition-all cursor-pointer shrink-0 absolute top-5 right-5">
                            <X className="h-5 w-5" />
                        </DialogClose>
                    </DialogHeader>

                    {selectedGroup && (
                        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4 scrollbar-none bg-slate-50">
                            {/* Checklist Header */}
                            <div className="flex justify-between items-center px-1 pb-2 border-b border-slate-100/65">
                                <label className="flex items-center gap-2 text-[10px] font-black text-slate-400 uppercase tracking-widest cursor-pointer select-none">
                                    <input
                                        type="checkbox"
                                        checked={selectedItemIdsForBatch.length === selectedGroup.items.length}
                                        onChange={toggleAllItems}
                                        className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary/25 accent-primary cursor-pointer"
                                    />
                                    Selecionar Todos ({selectedItemIdsForBatch.length}/{selectedGroup.items.length})
                                </label>
                                <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                                    Total: {formatCurrency(selectedGroup.items.reduce((acc, item) => acc + Number(item.valor), 0))}
                                </span>
                            </div>

                            {/* Group list */}
                            <div className="space-y-2">
                                {selectedGroup.items.map(item => {
                                    const isSelected = selectedItemIdsForBatch.includes(item.id)
                                    return (
                                        <div 
                                            key={item.id}
                                            onClick={() => toggleItemSelection(item.id)}
                                            className={`flex items-center justify-between p-3.5 hover:bg-slate-50/50 transition-all rounded-2xl border border-slate-100/80 cursor-pointer select-none ${isSelected ? 'bg-primary/[0.01] border-primary/20 shadow-2xs' : 'bg-white'}`}
                                        >
                                            <div className="flex items-center gap-3.5 min-w-0 flex-1">
                                                <input
                                                    type="checkbox"
                                                    checked={isSelected}
                                                    readOnly
                                                    className="h-4.5 w-4.5 rounded border-slate-300 text-primary focus:ring-primary/25 accent-primary pointer-events-none shrink-0"
                                                />
                                                <div className="min-w-0 space-y-0.5">
                                                    <span className="text-xs font-bold text-slate-800 block">
                                                        {new Date(item.data).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })}
                                                    </span>
                                                    <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider truncate">
                                                        {groupBy !== 'POSTO' && `${item.posto.nome}`}
                                                        {groupBy !== 'DIARISTA' && ` • Cobriu: ${item.diarista.nome}`}
                                                        {groupBy !== 'RESERVA' && item.reserva?.nome && ` • Faltou: ${item.reserva.nome}`}
                                                    </p>
                                                </div>
                                            </div>
                                            <div className="flex items-center gap-2 shrink-0 ml-3" onClick={(e) => e.stopPropagation()}>
                                                <div className="text-right flex flex-col items-end gap-1">
                                                    <span className="text-sm font-black text-slate-900 tracking-tight">
                                                        {formatCurrency(item.valor)}
                                                    </span>
                                                    <span className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[8px] font-black tracking-wider border ${
                                                        item.status === 'PENDENTE' ? 'bg-slate-50 border-slate-200/60 text-slate-500' :
                                                        item.status === 'APROVADO_N1' ? 'bg-yellow-50 border-yellow-100 text-yellow-600' :
                                                        item.status === 'APROVADO' ? 'bg-green-50 border-green-100 text-green-600' :
                                                        'bg-red-50 border-red-100 text-red-600'
                                                    }`}>
                                                        {getStatusTextLabel(item.status, item.aprovadorN1?.nome)}
                                                    </span>
                                                </div>
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    onClick={() => {
                                                        setDetailItem(item)
                                                    }}
                                                    className="h-8 w-8 text-slate-400 hover:text-primary hover:bg-slate-100 rounded-lg cursor-pointer shrink-0"
                                                >
                                                    <Search className="h-4 w-4" />
                                                </Button>
                                            </div>
                                        </div>
                                    )
                                })}
                            </div>
                        </div>
                    )}

                    <DialogFooter className="px-5 py-3 border-t border-slate-100/60 bg-white shrink-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 w-full">
                        <Button 
                            variant="ghost" 
                            onClick={() => setSelectedGroup(null)} 
                            className="w-full sm:w-auto font-bold uppercase tracking-wider text-[11px] text-slate-500 hover:bg-slate-100 h-9 px-4 shrink-0"
                        >
                            Fechar
                        </Button>
                        {selectedGroup && (
                            <Button
                                disabled={selectedItemIdsForBatch.length === 0}
                                className="bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-105 disabled:text-slate-400 text-white font-black uppercase tracking-wider text-[11px] h-9 px-4 w-full sm:w-auto cursor-pointer shrink-0"
                                onClick={() => {
                                    const selectedItems = selectedGroup.items.filter(item => selectedItemIdsForBatch.includes(item.id))
                                    setBatchItemsToApprove(selectedItems)
                                    setActionType('APROVAR')
                                    setJustificativa("")
                                }}
                            >
                                <CheckCircle className="mr-1.5 h-4 w-4 hidden sm:inline" /> Aprovar ({selectedItemIdsForBatch.length}) em Lote
                            </Button>
                        )}
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    )
}
