"use client";

import { useState, useMemo, useCallback, useRef, useEffect, useLayoutEffect } from "react";
import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import { Plus, Trash2, Pencil, ChevronDown, ChevronRight, Check, Tags, ListFilter, X, ArrowLeftRight } from "lucide-react";
import { TransactionForm } from "@/components/TransactionForm";
import { TagSubtagInput } from "@/components/TagSubtagInput";
import { useData } from "@/context/DataContext";
import {
  getTagPath,
  getTagIdsForFilter,
  tagHasSubtags,
  getAllDescendants,
  flattenTagTree,
  buildTagTree,
} from "@/lib/tags-utils";
import { formatLocalDate, getLocalDateString } from "@/lib/dateUtils";
import { DateRangePicker } from "@/components/DateRangePicker";
import {
  groupParceladas,
  isParcelada,
  filterGruposAtivos,
  filterGruposEncerrados,
  parseParcela,
} from "@/lib/parcelas-utils";
import { getDataVencimentoFatura, getMesEfetivo } from "@/lib/fluxoCaixa";
import {
  filtrarTransacoesParaLista,
  getContaDestinoTransferencia,
  isTransferencia,
  isTransferenciaOrigem,
} from "@/lib/transferencias";
import { sortTransacoesDesc } from "@/lib/transacoes-utils";
import type { Transacao } from "@/types";

export default function TransacoesPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { transacoes, tags, contas, loading, deleteTransacao, saveTransacao, createTag } = useData();
  const [showForm, setShowForm] = useState(false);
  const [editingTransaction, setEditingTransaction] = useState<Transacao | null>(null);
  const [filterTagId, setFilterTagId] = useState<string | null>(null);
  const [includeSubtags, setIncludeSubtags] = useState(true);
  const [selectedSubtagIds, setSelectedSubtagIds] = useState<string[]>([]);
  const [subtagDropdownOpen, setSubtagDropdownOpen] = useState(false);
  const [searchDesc, setSearchDesc] = useState("");
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [bulkTagIds, setBulkTagIds] = useState<string[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [filterDataDe, setFilterDataDe] = useState<string>("");
  const [filterDataAte, setFilterDataAte] = useState<string>("");
  const [filterConta, setFilterConta] = useState<string | null>(null);
  const [filterSomenteTransferencias, setFilterSomenteTransferencias] = useState(false);
  const [expandedParceladaKey, setExpandedParceladaKey] = useState<string | null>(null);
  const [parceladasModalOpen, setParceladasModalOpen] = useState(false);
  const [parceladasTab, setParceladasTab] = useState<"ativas" | "encerradas">("ativas");
  const subtagDropdownRef = useRef<HTMLDivElement>(null);
  const scrollYRef = useRef(0);
  const scrollAnchorRef = useRef<{ id: string; offset: number } | null>(null);
  const pendingScrollRestoreRef = useRef(false);
  const [uiHydrated, setUiHydrated] = useState(false);
  const [scrollRestoreTick, setScrollRestoreTick] = useState(0);

  const RECENT_DAYS = 30;

  const tagsFlat = useMemo(
    () => flattenTagTree(buildTagTree(tags)),
    [tags]
  );

  const subtagsDaTag = useMemo(
    () => (filterTagId ? getAllDescendants(filterTagId, tags) : []),
    [filterTagId, tags]
  );

  useEffect(() => {
    const tagFromUrl = searchParams.get("tag");
    if (tagFromUrl && tags.some((t) => t.id === tagFromUrl)) {
      setFilterTagId(tagFromUrl);
    }
  }, [searchParams, tags]);

  useEffect(() => {
    const contaFromUrl = searchParams.get("conta");
    if (contaFromUrl && contas.some((c) => c.nome === contaFromUrl)) {
      setFilterConta(contaFromUrl);
    }
  }, [searchParams, contas]);

  useEffect(() => {
    setFilterSomenteTransferencias(searchParams.get("tipo") === "transferencias");
  }, [searchParams]);

  const toggleFiltroTransferencias = useCallback(() => {
    const next = !filterSomenteTransferencias;
    setFilterSomenteTransferencias(next);
    const params = new URLSearchParams(searchParams.toString());
    if (next) params.set("tipo", "transferencias");
    else params.delete("tipo");
    const q = params.toString();
    router.replace(q ? `/transacoes?${q}` : "/transacoes", { scroll: false });
  }, [filterSomenteTransferencias, router, searchParams]);

  useEffect(() => {
    if (filterTagId && includeSubtags && subtagsDaTag.length > 0) {
      setSelectedSubtagIds(subtagsDaTag.map((t) => t.id));
    } else {
      setSelectedSubtagIds([]);
    }
  }, [filterTagId, includeSubtags, subtagsDaTag]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (subtagDropdownRef.current && !subtagDropdownRef.current.contains(e.target as Node)) {
        setSubtagDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const mesEfetivoUrl = searchParams.get("mesEfetivo");
  const mesEfetivoUrlOk = mesEfetivoUrl != null && /^\d{4}-\d{2}$/.test(mesEfetivoUrl);

  const transacoesFiltradas = useMemo(() => {
    let list = transacoes;
    if (!mesEfetivoUrlOk && !showAll) {
      const cutoff = new Date();
      cutoff.setDate(cutoff.getDate() - RECENT_DAYS);
      const [cy, cm, cd] = [cutoff.getFullYear(), cutoff.getMonth() + 1, cutoff.getDate()];
      const cutoffStr = `${cy}-${String(cm).padStart(2, "0")}-${String(cd).padStart(2, "0")}`;
      list = list.filter((t) => t.data >= cutoffStr);
    }
    if (filterTagId) {
      const ids = getTagIdsForFilter(
        filterTagId,
        tags,
        includeSubtags,
        includeSubtags ? selectedSubtagIds : undefined
      );
      list = list.filter((t) => t.tagIds.some((tid) => ids.includes(tid)));
    }
    if (searchDesc.trim()) {
      const q = searchDesc.trim().toLowerCase();
      list = list.filter((t) =>
        t.descricao.toLowerCase().includes(q)
      );
    }
    if (filterDataDe) {
      list = list.filter((t) => t.data >= filterDataDe);
    }
    if (filterDataAte) {
      list = list.filter((t) => t.data <= filterDataAte);
    }
    if (filterConta) {
      if (filterSomenteTransferencias) {
        list = list.filter((t) => {
          if (!isTransferenciaOrigem(t)) return false;
          const destino = getContaDestinoTransferencia(t, transacoes);
          return t.conta === filterConta || destino === filterConta;
        });
      } else {
        list = list.filter((t) => t.conta === filterConta);
      }
    }
    if (filterSomenteTransferencias) {
      list = list.filter((t) => isTransferenciaOrigem(t));
    }
    if (mesEfetivoUrlOk && mesEfetivoUrl != null) {
      list = list.filter((t) => getMesEfetivo(t, contas) === mesEfetivoUrl);
    }
    return list;
  }, [
    transacoes,
    showAll,
    mesEfetivoUrlOk,
    mesEfetivoUrl,
    filterTagId,
    tags,
    includeSubtags,
    selectedSubtagIds,
    searchDesc,
    filterDataDe,
    filterDataAte,
    filterConta,
    filterSomenteTransferencias,
    contas,
  ]);

  const totalFiltrado = useMemo(() => {
    if (filterSomenteTransferencias) {
      return transacoesFiltradas.reduce((s, t) => s + Math.abs(t.valor), 0);
    }
    return transacoesFiltradas.reduce((s, t) => s + t.valor, 0);
  }, [transacoesFiltradas, filterSomenteTransferencias]);

  const { transacoesNormais, parceladasGrupos } = useMemo(() => {
    const hoje = getLocalDateString();
    const grupos = groupParceladas(transacoesFiltradas);
    const gruposOrdenados = Array.from(grupos.entries()).sort(
      ([, a], [, b]) => (b[0]?.data ?? "").localeCompare(a[0]?.data ?? "")
    );
    // Com filtro de transferências, lista só transferências (sem parcelas na lista)
    const baseLista = filterSomenteTransferencias
      ? transacoesFiltradas
      : transacoesFiltradas.filter(
          (t) => !isParcelada(t.descricao) || t.data <= hoje
        );
    const paraLista = sortTransacoesDesc(filtrarTransacoesParaLista(baseLista));
    return {
      transacoesNormais: paraLista,
      parceladasGrupos: gruposOrdenados,
    };
  }, [transacoesFiltradas, filterSomenteTransferencias]);

  const parceladasTodosOrdenados = useMemo(() => {
    const grupos = groupParceladas(transacoes);
    return Array.from(grupos.entries()).sort(([, a], [, b]) =>
      (b[0]?.data ?? "").localeCompare(a[0]?.data ?? "")
    );
  }, [transacoes]);

  const vencimento = useCallback((t: Transacao) => getDataVencimentoFatura(t, contas), [contas]);

  const parceladasGruposAtivos = useMemo(
    () => filterGruposAtivos(parceladasTodosOrdenados, vencimento),
    [parceladasTodosOrdenados, vencimento]
  );

  const parceladasGruposEncerrados = useMemo(
    () => filterGruposEncerrados(parceladasTodosOrdenados, vencimento),
    [parceladasTodosOrdenados, vencimento]
  );

  const parceladasGruposNaAba = parceladasTab === "ativas" ? parceladasGruposAtivos : parceladasGruposEncerrados;

  const captureListPosition = useCallback(() => {
    scrollYRef.current = window.scrollY;
    const nodes = Array.from(
      document.querySelectorAll<HTMLElement>("[data-transacao-id]")
    );
    const navClearance = 72;
    for (const node of nodes) {
      const rect = node.getBoundingClientRect();
      if (rect.bottom > navClearance) {
        const id = node.dataset.transacaoId;
        scrollAnchorRef.current = id ? { id, offset: rect.top } : null;
        return;
      }
    }
    scrollAnchorRef.current = null;
  }, []);

  const restoreScroll = useCallback(() => {
    const apply = () => {
      const anchor = scrollAnchorRef.current;
      if (anchor) {
        const el = document.querySelector<HTMLElement>(
          `[data-transacao-id="${anchor.id}"]`
        );
        if (el) {
          const delta = el.getBoundingClientRect().top - anchor.offset;
          if (Math.abs(delta) > 1) window.scrollBy(0, delta);
          return;
        }
      }
      window.scrollTo(0, scrollYRef.current);
    };
    requestAnimationFrame(() => {
      requestAnimationFrame(apply);
    });
  }, []);

  const openNewForm = useCallback(() => {
    if (showForm) return;
    captureListPosition();
    setEditingTransaction(null);
    setShowForm(true);
  }, [captureListPosition, showForm]);

  const openEditForm = (t: Transacao) => {
    captureListPosition();
    setEditingTransaction(t);
    setExpandedId(null);
  };

  const closeForm = useCallback(() => {
    pendingScrollRestoreRef.current = true;
    setShowForm(false);
    setEditingTransaction(null);
    setScrollRestoreTick((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!showForm) return;
    const y = scrollYRef.current;
    const { overflow, position, top, width } = document.body.style;
    document.body.style.overflow = "hidden";
    document.body.style.position = "fixed";
    document.body.style.top = `-${y}px`;
    document.body.style.width = "100%";
    return () => {
      document.body.style.overflow = overflow;
      document.body.style.position = position;
      document.body.style.top = top;
      document.body.style.width = width;
    };
  }, [showForm]);

  useEffect(() => {
    if (loading || showForm || editingTransaction) return;
    if (!pendingScrollRestoreRef.current) return;
    pendingScrollRestoreRef.current = false;
    restoreScroll();
  }, [loading, showForm, editingTransaction, transacoes, restoreScroll, scrollRestoreTick]);

  useEffect(() => {
    const onNova = () => openNewForm();
    window.addEventListener("finance-app:nova-transacao", onNova);
    return () => window.removeEventListener("finance-app:nova-transacao", onNova);
  }, [openNewForm]);

  useLayoutEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = sessionStorage.getItem("finance-app-transacoes-ui");
      if (raw) {
        const saved = JSON.parse(raw) as {
          showAll?: boolean;
          searchDesc?: string;
          filterDataDe?: string;
          filterDataAte?: string;
          filterConta?: string | null;
          filterTagId?: string | null;
          includeSubtags?: boolean;
          filterSomenteTransferencias?: boolean;
          scrollY?: number;
        };
        const tagFromUrl = searchParams.get("tag");
        const contaFromUrl = searchParams.get("conta");
        const tipoFromUrl = searchParams.get("tipo");
        if (typeof saved.showAll === "boolean") setShowAll(saved.showAll);
        if (typeof saved.searchDesc === "string") setSearchDesc(saved.searchDesc);
        if (typeof saved.filterDataDe === "string") setFilterDataDe(saved.filterDataDe);
        if (typeof saved.filterDataAte === "string") setFilterDataAte(saved.filterDataAte);
        if (!contaFromUrl && (saved.filterConta === null || typeof saved.filterConta === "string")) {
          setFilterConta(saved.filterConta);
        }
        if (!tagFromUrl && (saved.filterTagId === null || typeof saved.filterTagId === "string")) {
          setFilterTagId(saved.filterTagId);
        }
        if (typeof saved.includeSubtags === "boolean") setIncludeSubtags(saved.includeSubtags);
        if (
          tipoFromUrl !== "transferencias" &&
          typeof saved.filterSomenteTransferencias === "boolean"
        ) {
          setFilterSomenteTransferencias(saved.filterSomenteTransferencias);
        }
        if (typeof saved.scrollY === "number") {
          scrollYRef.current = saved.scrollY;
          pendingScrollRestoreRef.current = true;
        }
      }
    } catch {
      // ignore
    }
    setUiHydrated(true);
    setScrollRestoreTick((n) => n + 1);
    // Restaura só na montagem; URL continua sendo a fonte dos filtros vindos de outras telas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!uiHydrated) return;
    try {
      sessionStorage.setItem(
        "finance-app-transacoes-ui",
        JSON.stringify({
          showAll,
          searchDesc,
          filterDataDe,
          filterDataAte,
          filterConta,
          filterTagId,
          includeSubtags,
          filterSomenteTransferencias,
          scrollY: scrollYRef.current,
        })
      );
    } catch {
      // ignore
    }
  }, [
    showAll,
    searchDesc,
    filterDataDe,
    filterDataAte,
    filterConta,
    filterTagId,
    includeSubtags,
    filterSomenteTransferencias,
    uiHydrated,
  ]);

  useEffect(() => {
    const onScroll = () => {
      if (!uiHydrated || showForm) return;
      scrollYRef.current = window.scrollY;
      try {
        const raw = sessionStorage.getItem("finance-app-transacoes-ui");
        const saved = raw ? JSON.parse(raw) : {};
        sessionStorage.setItem(
          "finance-app-transacoes-ui",
          JSON.stringify({ ...saved, scrollY: window.scrollY })
        );
      } catch {
        // ignore
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [showForm, uiHydrated]);

  const handleDelete = (t: Transacao) => {
    let msg: string;
    if (isTransferencia(t)) {
      msg = "Excluir esta transferência? As duas contas serão desfeitas.";
    } else if (isParcelada(t.descricao)) {
      const p = parseParcela(t.descricao);
      msg = p
        ? `Parcela ${p.n}/${p.total} de uma compra parcelada. Excluir só esta? O grupo ficará incompleto — no modal Parceladas você pode excluir todas de uma vez.`
        : "Excluir esta parcela?";
    } else {
      msg = "Excluir esta transação?";
    }
    if (!confirm(msg)) return;
    deleteTransacao(t.id);
  };

  const handleBulkApplyTags = () => {
    transacoesFiltradas.forEach((t) => {
      saveTransacao({ ...t, tagIds: bulkTagIds });
    });
    setBulkEditOpen(false);
    setBulkTagIds([]);
  };

  const openBulkEdit = () => {
    setBulkTagIds([]);
    setBulkEditOpen(true);
  };

  const formatBRL = (n: number) =>
    new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: "BRL",
    }).format(n);

  const formatDate = (d: string) =>
    formatLocalDate(d, { day: "2-digit", month: "short" });

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[40vh]">
        <div className="animate-pulse text-slate-500">Carregando...</div>
      </div>
    );
  }

  return (
    <div className="space-y-6 min-w-0 pb-20">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-100">Transações</h1>
          <p className="text-slate-400 mt-1">Gerencie entradas e saídas</p>
        </div>
        <button
          type="button"
          onClick={openNewForm}
          className="flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-brand-500 text-white font-medium hover:bg-brand-600 active:opacity-90 transition-colors cursor-pointer min-h-[48px] touch-target"
        >
          <Plus size={20} />
          Nova
        </button>
      </div>

      {!showForm && !editingTransaction && !bulkEditOpen && !parceladasModalOpen && (
        <button
          type="button"
          onClick={openNewForm}
          className="fixed z-40 flex items-center justify-center gap-2 rounded-full bg-brand-500 text-white font-medium shadow-lg shadow-black/40 hover:bg-brand-600 active:opacity-90 transition-colors cursor-pointer min-h-[52px] min-w-[52px] px-4 touch-target bottom-[max(1.25rem,env(safe-area-inset-bottom,0px))] right-[max(1.25rem,env(safe-area-inset-right,0px))]"
          aria-label="Nova transação"
        >
          <Plus size={22} />
          <span className="pr-1">Nova</span>
        </button>
      )}

      {showForm && !editingTransaction && (
        <div
          className="modal-overlay"
          onClick={closeForm}
        >
          <div
            className="modal-content-centered glass rounded-xl p-6 w-full max-w-lg overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <TransactionForm onSuccess={closeForm} showCancel onCancel={closeForm} />
          </div>
        </div>
      )}

      <div className="glass rounded-xl overflow-visible">
        <div className="p-4 phone:p-3.5 tablet:p-5 ipad:p-6 border-b border-slate-700/50 space-y-3 phone:space-y-2.5 tablet:space-y-4 ipad:space-y-5">
          <div className="grid grid-cols-1 gap-4 phone:gap-3 tablet:grid-cols-2 lg:grid-cols-3 ipad:gap-5 space-y-3 tablet:space-y-0">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
            <label className="text-sm text-slate-400 shrink-0">Buscar:</label>
            <input
              type="text"
              value={searchDesc}
              onChange={(e) => setSearchDesc(e.target.value)}
              placeholder="Ex: Metro, Uber..."
              className="flex-1 min-w-0 min-h-[44px] px-3 py-2 rounded-lg text-sm bg-slate-800 border border-slate-700 text-slate-200 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-brand-500/50"
            />
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3 tablet:flex-row">
            <label className="text-sm text-slate-400 shrink-0">Filtrar por conta:</label>
            <select
              value={filterConta ?? ""}
              onChange={(e) => {
                const v = e.target.value;
                setFilterConta(v || null);
              }}
              className="flex-1 min-w-0 min-h-[44px] px-3 py-2 rounded-lg text-sm font-medium bg-slate-800 border border-slate-700 text-slate-200 focus:outline-none focus:ring-2 focus:ring-brand-500/50"
            >
              <option value="">Todas</option>
              {contas.map((c) => (
                <option key={c.nome} value={c.nome}>
                  {c.nome}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3 tablet:flex-row">
            <label className="text-sm text-slate-400 shrink-0">Filtrar por tag:</label>
            <select
              value={filterTagId ?? ""}
              onChange={(e) => {
                const v = e.target.value;
                setFilterTagId(v || null);
              }}
              className="flex-1 min-w-0 min-h-[44px] px-3 py-2 rounded-lg text-sm font-medium bg-slate-800 border border-slate-700 text-slate-200 focus:outline-none focus:ring-2 focus:ring-brand-500/50"
            >
              <option value="">Todas</option>
              {tagsFlat.map((tag) => (
                <option key={tag.id} value={tag.id}>
                  {getTagPath(tag, tags)}
                </option>
              ))}
            </select>
          </div>
          </div>
          {mesEfetivoUrlOk && mesEfetivoUrl && (
            <p className="text-xs text-amber-400/90 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>
                Filtro do dashboard: mês contábil <span className="font-mono">{mesEfetivoUrl}</span>
                {filterConta ? ` · conta ${filterConta}` : ""}.
              </span>
              <Link
                href={(() => {
                  const p = new URLSearchParams();
                  if (filterConta) p.set("conta", filterConta);
                  if (filterTagId) p.set("tag", filterTagId);
                  const q = p.toString();
                  return q ? `/transacoes?${q}` : "/transacoes";
                })()}
                className="text-brand-400 hover:underline whitespace-nowrap"
              >
                Remover mês contábil
              </Link>
            </p>
          )}
          {filterTagId && tagHasSubtags(filterTagId, tags) && (
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2 text-sm text-slate-400 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeSubtags}
                  onChange={(e) => setIncludeSubtags(e.target.checked)}
                  className="rounded border-slate-600 bg-slate-800 text-brand-500 focus:ring-brand-500/50"
                />
                <span>Incluir subtags</span>
              </label>
              {includeSubtags && subtagsDaTag.length > 0 && (
                <div className="relative" ref={subtagDropdownRef}>
                  <button
                    type="button"
                    onClick={() => setSubtagDropdownOpen((o) => !o)}
                    className="flex items-center gap-2 min-h-[36px] px-3 py-1.5 rounded-lg text-sm bg-slate-800 border border-slate-700 text-slate-300 hover:bg-slate-700/50"
                  >
                    {selectedSubtagIds.length === subtagsDaTag.length
                      ? "Todas"
                      : `${selectedSubtagIds.length} de ${subtagsDaTag.length}`}
                    <ChevronDown
                      size={14}
                      className={`transition-transform ${subtagDropdownOpen ? "rotate-180" : ""}`}
                    />
                  </button>
                  {subtagDropdownOpen && (
                    <div
                      className="modal-overlay"
                      onClick={() => setSubtagDropdownOpen(false)}
                    >
                      <div
                        className="modal-content-centered w-full max-w-sm overflow-y-auto rounded-xl bg-slate-800 border border-slate-700 shadow-xl"
                        onClick={(e) => e.stopPropagation()}
                      >
                      <div className="p-2">
                      {subtagsDaTag.length > 2 && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedSubtagIds(
                              selectedSubtagIds.length === subtagsDaTag.length
                                ? []
                                : subtagsDaTag.map((t) => t.id)
                            );
                          }}
                          className="w-full px-3 py-2 text-left text-xs text-brand-400 hover:bg-slate-700/50"
                        >
                          {selectedSubtagIds.length === subtagsDaTag.length
                            ? "Desmarcar todas"
                            : "Selecionar todas"}
                        </button>
                      )}
                      {subtagsDaTag.map((st) => {
                        const checked = selectedSubtagIds.includes(st.id);
                        return (
                          <label
                            key={st.id}
                            className="flex items-center gap-2 px-3 py-2 cursor-pointer hover:bg-slate-700/50 min-w-0"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                setSelectedSubtagIds((prev) =>
                                  prev.includes(st.id)
                                    ? prev.filter((id) => id !== st.id)
                                    : [...prev, st.id]
                                );
                              }}
                              className="sr-only"
                            />
                            <span className="w-4 h-4 flex items-center justify-center rounded border border-slate-600 bg-slate-900 shrink-0">
                              {checked && <Check size={12} className="text-brand-400" />}
                            </span>
                            <span className="text-sm text-slate-200 break-words min-w-0">
                              {getTagPath(st, tags)}
                            </span>
                          </label>
                        );
                      })}
                      </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
          {showAll && (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-3">
              <label className="text-sm text-slate-400 shrink-0 pt-1">Período:</label>
              <DateRangePicker
                dataDe={filterDataDe}
                dataAte={filterDataAte}
                onChange={(de, ate) => {
                  setFilterDataDe(de);
                  setFilterDataAte(ate);
                }}
              />
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAll(!showAll)}
              className="flex items-center gap-2 min-h-[36px] px-3 py-2 rounded-lg text-sm bg-slate-800 border border-slate-700 text-slate-300 hover:bg-slate-700/50"
            >
              <ListFilter size={16} />
              {showAll ? "Ver recentes" : "Ver todas"}
            </button>
            <button
              type="button"
              onClick={toggleFiltroTransferencias}
              className={`flex items-center gap-2 min-h-[36px] px-3 py-2 rounded-lg text-sm border ${
                filterSomenteTransferencias
                  ? "bg-brand-500/15 border-brand-500/40 text-brand-300"
                  : "text-slate-300 hover:text-slate-100 hover:bg-slate-700/50 border-slate-600"
              }`}
            >
              <ArrowLeftRight size={16} />
              Transferências
            </button>
            {transacoesFiltradas.length > 0 && !filterSomenteTransferencias && (
              <button
                type="button"
                onClick={openBulkEdit}
                className="flex items-center gap-2 min-h-[36px] px-3 py-2 rounded-lg text-sm text-brand-400 hover:text-brand-300 hover:bg-brand-500/10 border border-brand-500/30"
              >
                <Tags size={16} />
                Editar tags em massa ({transacoesFiltradas.length})
              </button>
            )}
            {(parceladasGruposAtivos.length > 0 || parceladasGruposEncerrados.length > 0) &&
              !filterSomenteTransferencias && (
              <button
                type="button"
                onClick={() => {
                  setParceladasTab(parceladasGruposAtivos.length > 0 ? "ativas" : "encerradas");
                  setExpandedParceladaKey(null);
                  setParceladasModalOpen(true);
                }}
                className="flex items-center gap-2 min-h-[36px] px-3 py-2 rounded-lg text-sm text-slate-300 hover:text-slate-100 hover:bg-slate-700/50 border border-slate-600"
              >
                <ChevronDown size={16} />
                Parceladas
                {parceladasGruposAtivos.length > 0 && (
                  <span className="text-slate-500">
                    ({parceladasGruposAtivos.length} em aberto
                    {parceladasGruposEncerrados.length > 0
                      ? ` · ${parceladasGruposEncerrados.length} encerradas`
                      : ""}
                    )
                  </span>
                )}
                {parceladasGruposAtivos.length === 0 && parceladasGruposEncerrados.length > 0 && (
                  <span className="text-slate-500">({parceladasGruposEncerrados.length} encerradas)</span>
                )}
              </button>
            )}
          </div>
        </div>
        {transacoesFiltradas.length === 0 ? (
          <div className="p-12 text-center text-slate-500">
            {filterSomenteTransferencias
              ? "Nenhuma transferência encontrada com os filtros aplicados."
              : filterTagId || filterConta || searchDesc.trim() || mesEfetivoUrlOk
                ? "Nenhuma transação encontrada com os filtros aplicados."
                : "Nenhuma transação ainda. Clique em \"Nova\" para começar."}
          </div>
        ) : (
          <>
          <ul className="divide-y divide-slate-700/50">
            {transacoesNormais.map((t) => {
              const isEditing = editingTransaction?.id === t.id;
              if (isEditing) {
                return (
                  <li key={t.id} data-transacao-id={t.id} className="p-4">
                    <TransactionForm
                      transaction={t}
                      onSuccess={closeForm}
                      showCancel
                      onCancel={closeForm}
                    />
                  </li>
                );
              }
              const transacaoTags = tags.filter((tg) => t.tagIds.includes(tg.id));
              const isExpanded = expandedId === t.id;
              const temComentario = !!t.comentario?.trim();
              const transferencia = isTransferencia(t);
              const contaDestino = transferencia
                ? getContaDestinoTransferencia(t, transacoes)
                : undefined;
              return (
                <li
                  key={t.id}
                  data-transacao-id={t.id}
                  className={`transition-colors ${
                    temComentario ? "cursor-pointer" : ""
                  }`}
                >
                  <div
                    role={temComentario ? "button" : undefined}
                    tabIndex={temComentario ? 0 : undefined}
                    onClick={() =>
                      temComentario &&
                      setExpandedId(isExpanded ? null : t.id)
                    }
                    onKeyDown={(e) =>
                      temComentario &&
                      (e.key === "Enter" || e.key === " ") &&
                      (e.preventDefault(), setExpandedId(isExpanded ? null : t.id))
                    }
                    className="p-4 hover:bg-slate-800/30 active:bg-slate-800/50"
                  >
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="font-medium text-slate-200 truncate">
                            {t.descricao}
                          </p>
                          {transferencia && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/25 shrink-0">
                              <ArrowLeftRight size={10} />
                              Transferência
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                          <span>{formatDate(t.data)}</span>
                          <span>•</span>
                          {transferencia && contaDestino ? (
                            <span className="break-words">
                              {t.conta} → {contaDestino}
                            </span>
                          ) : (
                            <span className="break-words">{t.conta}</span>
                          )}
                        </div>
                      </div>
                      <div
                        className="flex items-center gap-2 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <span
                          className={`font-semibold ${
                            transferencia
                              ? "text-sky-400"
                              : t.valor >= 0
                                ? "text-brand-400"
                                : "text-red-400"
                          }`}
                        >
                          {formatBRL(transferencia ? Math.abs(t.valor) : t.valor)}
                        </span>
                        <button
                          type="button"
                          onClick={() => openEditForm(t)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-brand-400 hover:bg-brand-500/10 transition-colors cursor-pointer"
                          title="Editar"
                        >
                          <Pencil size={18} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(t)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                          title="Excluir"
                        >
                          <Trash2 size={18} />
                        </button>
                      </div>
                    </div>
                    {transacaoTags.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5 min-w-0">
                        {transacaoTags.map((tg) => (
                          <span
                            key={tg.id}
                            className="text-xs px-2.5 py-1.5 rounded-lg break-words max-w-full min-w-0 leading-snug"
                            style={{
                              backgroundColor: `${tg.cor}20`,
                              color: tg.cor,
                              border: `1px solid ${tg.cor}50`,
                            }}
                          >
                            {getTagPath(tg, tags)}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  {isExpanded && t.comentario?.trim() && (
                    <div className="px-4 pb-4 pt-0">
                      <p className="text-sm text-slate-400 bg-slate-800/50 rounded-lg p-3 border border-slate-700/50">
                        {t.comentario}
                      </p>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {(filterTagId ||
            filterConta ||
            filterDataDe ||
            filterDataAte ||
            searchDesc.trim() ||
            mesEfetivoUrlOk ||
            filterSomenteTransferencias) && (
            <div className="p-4 border-t border-slate-700/50 flex justify-between items-center bg-slate-800/30">
              <span className="font-medium text-slate-300">
                {filterSomenteTransferencias
                  ? `Total (${transacoesFiltradas.length} transferências)`
                  : `Total (${transacoesFiltradas.length} transações)`}
              </span>
              <span
                className={`font-bold text-lg ${
                  filterSomenteTransferencias || totalFiltrado >= 0
                    ? "text-brand-400"
                    : "text-red-400"
                }`}
              >
                {formatBRL(totalFiltrado)}
              </span>
            </div>
          )}
          </>
        )}
      </div>

      {bulkEditOpen && (
        <div
          className="modal-overlay"
          onClick={() => setBulkEditOpen(false)}
        >
          <div
            className="modal-content-centered glass rounded-xl p-5 w-full max-w-md overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-semibold text-slate-200 mb-2">
              Editar tags em massa
            </h3>
            <p className="text-sm text-slate-400 mb-4">
              {transacoesFiltradas.length} transação(ões) serão atualizadas.
            </p>
            <div className="mb-4">
              <label className="block text-sm text-slate-400 mb-2">
                Novas tags
              </label>
              <TagSubtagInput
                selectedIds={bulkTagIds}
                tags={tags}
                onCreateTag={createTag}
                onChange={setBulkTagIds}
                placeholder="Selecione as tags"
              />
            </div>
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setBulkEditOpen(false)}
                className="px-4 py-2 rounded-lg text-slate-400 hover:text-slate-200"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleBulkApplyTags}
                className="px-4 py-2 rounded-lg bg-brand-500 text-white font-medium hover:bg-brand-600"
              >
                Aplicar
              </button>
            </div>
          </div>
        </div>
      )}

      {parceladasModalOpen && (
        <div
          className="modal-overlay"
          onClick={() => setParceladasModalOpen(false)}
        >
          <div
            className="modal-content-centered glass rounded-xl w-full max-w-lg overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 border-b border-slate-700/50 flex items-center justify-between shrink-0">
              <h3 className="text-lg font-semibold text-slate-200">Compras parceladas</h3>
              <button
                type="button"
                onClick={() => setParceladasModalOpen(false)}
                className="p-2 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-700/50"
              >
                <X size={20} />
              </button>
            </div>
            <div className="flex shrink-0 border-b border-slate-700/50 px-2 gap-1">
              <button
                type="button"
                onClick={() => {
                  setParceladasTab("ativas");
                  setExpandedParceladaKey(null);
                }}
                className={`flex-1 py-2.5 text-sm font-medium transition-colors rounded-t-lg ${
                  parceladasTab === "ativas"
                    ? "text-brand-400 border-b-2 border-brand-400 bg-slate-900/30"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Em aberto ({parceladasGruposAtivos.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setParceladasTab("encerradas");
                  setExpandedParceladaKey(null);
                }}
                className={`flex-1 py-2.5 text-sm font-medium transition-colors rounded-t-lg ${
                  parceladasTab === "encerradas"
                    ? "text-brand-400 border-b-2 border-brand-400 bg-slate-900/30"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Encerradas ({parceladasGruposEncerrados.length})
              </button>
            </div>
            <ul className="divide-y divide-slate-700/30 overflow-y-auto flex-1 min-h-0">
              {parceladasGruposNaAba.length === 0 ? (
                <li className="p-8 text-center text-slate-500 text-sm">
                  Nenhuma compra parcelada nesta aba.
                </li>
              ) : null}
              {parceladasGruposNaAba.map(([groupKey, parcelas]) => {
                const baseDesc = parcelas[0] ? parcelas[0].descricao.replace(/\s+\d+\/\d+$/, "") : "";
                const totalValor = parcelas.reduce((s, p) => s + p.valor, 0);
                const isExpanded = expandedParceladaKey === groupKey;
                const isEditing = editingTransaction && parcelas.some((p) => p.id === editingTransaction.id);
                if (isEditing && editingTransaction) {
                  return (
                    <li key={groupKey} className="p-4">
                      <TransactionForm
                        transaction={editingTransaction}
                        onSuccess={closeForm}
                        showCancel
                        onCancel={closeForm}
                      />
                    </li>
                  );
                }
                return (
                  <li key={groupKey} className="transition-colors">
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => setExpandedParceladaKey(isExpanded ? null : groupKey)}
                      onKeyDown={(e) =>
                        (e.key === "Enter" || e.key === " ") &&
                        (e.preventDefault(), setExpandedParceladaKey(isExpanded ? null : groupKey))
                      }
                      className="p-4 hover:bg-slate-800/30 active:bg-slate-800/50 cursor-pointer flex items-center gap-2"
                    >
                      {isExpanded ? (
                        <ChevronDown size={18} className="text-slate-500 shrink-0" />
                      ) : (
                        <ChevronRight size={18} className="text-slate-500 shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-slate-200 break-words">{baseDesc}</p>
                        <div className="mt-0.5 text-xs text-slate-500">
                          {(() => {
                            const esperado =
                              parseParcela(parcelas[0]?.descricao ?? "")?.total ??
                              parcelas.length;
                            const incompleto = parcelas.length < esperado;
                            return (
                              <>
                                {parcelas.length} de {esperado} parcelas
                                {incompleto && (
                                  <span className="text-amber-400/90">
                                    {" "}
                                    ({esperado - parcelas.length} ausente
                                    {esperado - parcelas.length !== 1 ? "s" : ""})
                                  </span>
                                )}
                                {" • "}
                                {formatDate(parcelas[0]?.data ?? "")} • {parcelas[0]?.conta ?? ""}
                              </>
                            );
                          })()}
                        </div>
                      </div>
                      <div
                        className="flex items-center gap-2 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <span
                          className={`font-semibold ${
                            totalValor >= 0 ? "text-brand-400" : "text-red-400"
                          }`}
                        >
                          {formatBRL(totalValor)}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openEditForm(parcelas[0]!);
                          }}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-brand-400 hover:bg-brand-500/10 transition-colors cursor-pointer"
                          title="Editar"
                        >
                          <Pencil size={18} />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (confirm(`Excluir todas as ${parcelas.length} parcelas?`)) {
                              parcelas.forEach((p) => deleteTransacao(p.id));
                              if (parceladasGruposNaAba.length <= 1) setParceladasModalOpen(false);
                            }
                          }}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                          title="Excluir todas"
                        >
                          <Trash2 size={18} />
                        </button>
                      </div>
                    </div>
                    {isExpanded && (() => {
                      const hoje = getLocalDateString();
                      const vencimentosNaoPagos = parcelas
                        .map((p) => getDataVencimentoFatura(p, contas))
                        .filter((v) => v >= hoje);
                      const proximoVencimento = vencimentosNaoPagos.sort()[0] ?? null;
                      return (
                      <div className="border-t border-slate-700/30 bg-slate-900/30">
                        {parcelas.map((p) => {
                          const isParcelaEditing = editingTransaction?.id === p.id;
                          if (isParcelaEditing) {
                            return (
                              <div key={p.id} className="p-4 pl-12">
                                <TransactionForm
                                  transaction={p}
                                  onSuccess={closeForm}
                                  showCancel
                                  onCancel={closeForm}
                                />
                              </div>
                            );
                          }
                          const vencFatura = getDataVencimentoFatura(p, contas);
                          const paga = vencFatura < hoje;
                          const naFaturaAtual = !paga && proximoVencimento !== null && vencFatura === proximoVencimento;
                          return (
                            <div
                              key={p.id}
                              className={`px-4 py-3 pl-12 flex items-center justify-between gap-2 hover:bg-slate-800/20 ${paga ? "opacity-70" : ""}`}
                            >
                              <div className="min-w-0 flex-1">
                                <p className="text-sm text-slate-300 break-words">{p.descricao}</p>
                                <div className="text-xs text-slate-500 flex items-center gap-2 mt-0.5 flex-wrap">
                                  {formatDate(p.data)}
                                  {naFaturaAtual && (
                                    <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-400 text-xs font-medium">
                                      Na fatura atual
                                    </span>
                                  )}
                                  {paga && (
                                    <span className="text-emerald-500/90 text-xs font-medium">✓ Paga</span>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span
                                  className={`text-sm font-medium ${
                                    p.valor >= 0 ? "text-brand-400" : "text-red-400"
                                  }`}
                                >
                                  {formatBRL(p.valor)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => openEditForm(p)}
                                  className="p-1 rounded-lg text-slate-500 hover:text-brand-400 hover:bg-brand-500/10 transition-colors cursor-pointer"
                                  title="Editar"
                                >
                                  <Pencil size={16} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (confirm("Excluir esta parcela?")) deleteTransacao(p.id);
                                  }}
                                  className="p-1 rounded-lg text-slate-500 hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                                  title="Excluir"
                                >
                                  <Trash2 size={16} />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                        {parcelas[0] && tags.filter((tg) => parcelas[0]!.tagIds.includes(tg.id)).length > 0 && (
                          <div className="px-4 pb-3 pl-12 flex flex-wrap gap-1.5 min-w-0">
                            {tags
                              .filter((tg) => parcelas[0]!.tagIds.includes(tg.id))
                              .map((tg) => (
                                <span
                                  key={tg.id}
                                  className="text-xs px-2.5 py-1.5 rounded-lg break-words max-w-full min-w-0 leading-snug"
                                  style={{
                                    backgroundColor: `${tg.cor}20`,
                                    color: tg.cor,
                                    border: `1px solid ${tg.cor}50`,
                                  }}
                                >
                                  {getTagPath(tg, tags)}
                                </span>
                              ))}
                          </div>
                        )}
                      </div>
                    );
                    })()}
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
