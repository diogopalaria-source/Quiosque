import React, { useMemo, useState } from 'react';
import { 
  BarChart3, 
  TrendingUp, 
  ChevronRight, 
  ChevronDown, 
  Layers, 
  DollarSign, 
  ArrowUpRight,
  ArrowDownRight,
  Search,
  X,
  TrendingDown,
  Zap,
  Percent
} from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip
} from 'recharts';
import { FinancialRecord } from '../types';
import { formatCurrency, cn } from '../lib/utils';
import { MultiSelect } from './MultiSelect';

interface MultiLevelAnalysisProps {
  financial: FinancialRecord[];
}

const getTipo = (f: FinancialRecord): 'Despesa' | 'Receita' => {
  const raw = String(f.tipo || '').toLowerCase().trim();
  return raw.includes('receita') || raw.startsWith('e') ? 'Receita' : 'Despesa';
};

const getClassificacao = (f: FinancialRecord): string =>
  String(f.classificacao || '').trim() || 'Geral';

const getDetalhes = (f: FinancialRecord): string =>
  String(f.detalhes || '').trim() || 'Outros';

const getObservacoes = (f: FinancialRecord): string =>
  String(f.observacoes || '').trim() || 'Sem observação';

const formatCompactBRL = (value: number): string => {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `R$ ${(value / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `R$ ${(value / 1_000).toFixed(1)}k`;
  return `R$ ${value.toFixed(0)}`;
};

export const MultiLevelAnalysis: React.FC<MultiLevelAnalysisProps> = ({ financial = [] }) => {
  // Master Filter: Nível 1 (apenas Despesa ou Receita)
  const [selectedTipo, setSelectedTipo] = useState<'Despesa' | 'Receita'>('Despesa');
  const [selectedClassifications, setSelectedClassifications] = useState<string[]>([]);
  const [selectedDetalhes, setSelectedDetalhes] = useState<string[]>([]);
  const [selectedObservacoes, setSelectedObservacoes] = useState<string[]>([]);
  const [searchTerm, setSearchTerm] = useState<string>('');

  const [expandedTipo, setExpandedTipo] = useState<Record<string, boolean>>({ 'Despesa': true, 'Receita': true });
  const [expandedClass, setExpandedClass] = useState<Record<string, boolean>>({});
  const [expandedDetail, setExpandedDetail] = useState<Record<string, boolean>>({});

  const [selectedPeakMonthFilter, setSelectedPeakMonthFilter] = useState<string | null>(null);

  const handleSelectObservationHighlight = (obsName: string) => {
    if (!obsName || obsName.includes('Nenhum') || obsName === '-') return;
    if (selectedObservacoes.length === 1 && selectedObservacoes[0] === obsName) {
      setSelectedObservacoes([]);
      return;
    }
    const match = level1Records.find(f => getObservacoes(f) === obsName);
    if (match) {
      const tipo = getTipo(match);
      const cls = getClassificacao(match);
      const det = getDetalhes(match);

      setSelectedTipo(tipo);
      setSelectedClassifications([cls]);
      setSelectedDetalhes([det]);
      setSelectedObservacoes([obsName]);

      const classKey = `${tipo}__${cls}`;
      const detailKey = `${classKey}__${det}`;
      setExpandedClass(prev => ({ ...prev, [classKey]: true }));
      setExpandedDetail(prev => ({ ...prev, [detailKey]: true }));
      setExpandedTipo(prev => ({ ...prev, [tipo]: true }));
    }
  };

  const handleSelectPeakMonth = (month: string) => {
    if (!month || month === '-') return;
    if (selectedPeakMonthFilter === month) {
      setSelectedPeakMonthFilter(null);
    } else {
      setSelectedPeakMonthFilter(month);
    }
  };

  // Base records for selected Tipo
  const level1Records = useMemo(() => {
    return financial.filter(f => getTipo(f) === selectedTipo);
  }, [financial, selectedTipo]);

  // Cascading options for Level 2 (Classificação)
  const classificationsList = useMemo(() => {
    const set = new Set<string>();
    level1Records.forEach(f => set.add(getClassificacao(f)));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [level1Records]);

  const level2Records = useMemo(() => {
    if (selectedClassifications.length === 0) return level1Records;
    return level1Records.filter(f => selectedClassifications.includes(getClassificacao(f)));
  }, [level1Records, selectedClassifications]);

  // Cascading options for Level 3 (Detalhes)
  const detalhesList = useMemo(() => {
    const set = new Set<string>();
    level2Records.forEach(f => set.add(getDetalhes(f)));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [level2Records]);

  const level3Records = useMemo(() => {
    if (selectedDetalhes.length === 0) return level2Records;
    return level2Records.filter(f => selectedDetalhes.includes(getDetalhes(f)));
  }, [level2Records, selectedDetalhes]);

  // Cascading options for Level 4 (Observações)
  const observacoesList = useMemo(() => {
    const set = new Set<string>();
    level3Records.forEach(f => set.add(getObservacoes(f)));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [level3Records]);

  // Extract all available months sorted chronologically
  const monthsList = useMemo(() => {
    const set = new Set<string>();
    financial.forEach(f => {
      if (f.mes) set.add(f.mes);
    });
    return Array.from(set).sort((a, b) => {
      const partsA = String(a || '').split('/');
      const partsB = String(b || '').split('/');
      const mA = Number(partsA[0]) || 0;
      const yA = Number(partsA[1]) || 0;
      const mB = Number(partsB[0]) || 0;
      const yB = Number(partsB[1]) || 0;
      return (yA * 12 + mA) - (yB * 12 + mB);
    });
  }, [financial]);

  // Final filtered records (Levels 1-4 multi-select + Peak Month + Text Search)
  const filteredRecords = useMemo(() => {
    let base = level3Records.filter(f => {
      if (selectedObservacoes.length > 0 && !selectedObservacoes.includes(getObservacoes(f))) return false;
      if (selectedPeakMonthFilter && f.mes !== selectedPeakMonthFilter) return false;
      return true;
    });

    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase().trim();
      base = base.filter(f => {
        const matchObs = getObservacoes(f).toLowerCase().includes(term);
        const matchDet = getDetalhes(f).toLowerCase().includes(term);
        const matchClass = getClassificacao(f).toLowerCase().includes(term);
        return matchObs || matchDet || matchClass;
      });
    }
    return base;
  }, [level3Records, selectedObservacoes, selectedPeakMonthFilter, searchTerm]);

  // Breadcrumb describing active filter path
  const activeFilterPath = useMemo(() => {
    const parts: string[] = [selectedTipo === 'Despesa' ? 'Custos / Despesas' : 'Receitas'];
    if (selectedClassifications.length > 0) {
      parts.push(selectedClassifications.length === 1 ? selectedClassifications[0] : `${selectedClassifications.length} classificações`);
    }
    if (selectedDetalhes.length > 0) {
      parts.push(selectedDetalhes.length === 1 ? selectedDetalhes[0] : `${selectedDetalhes.length} detalhes`);
    }
    if (selectedObservacoes.length > 0) {
      parts.push(selectedObservacoes.length === 1 ? selectedObservacoes[0] : `${selectedObservacoes.length} observações`);
    }
    if (selectedPeakMonthFilter) {
      parts.push(`Mês: ${selectedPeakMonthFilter}`);
    }
    if (searchTerm.trim()) parts.push(`"${searchTerm.trim()}"`);
    return parts.join(' ➔ ');
  }, [selectedTipo, selectedClassifications, selectedDetalhes, selectedObservacoes, selectedPeakMonthFilter, searchTerm]);

  // MoM Extremes for Level 4 (Observações) between latest month and previous month (By Value & By Percentage)
  const momExtremes = useMemo(() => {
    if (monthsList.length < 2 || filteredRecords.length === 0) {
      return { 
        maxIncVal: { name: 'Nenhum', val: 0, pct: 0, from: '-', to: '-' },
        maxIncPct: { name: 'Nenhum', val: 0, pct: 0, from: '-', to: '-' },
        maxDecVal: { name: 'Nenhum', val: 0, pct: 0, from: '-', to: '-' },
        maxDecPct: { name: 'Nenhum', val: 0, pct: 0, from: '-', to: '-' },
      };
    }

    const lastMonth = monthsList[monthsList.length - 1];
    const prevMonth = monthsList[monthsList.length - 2];

    const obsMap: Record<string, { lastVal: number; prevVal: number; diff: number; pct: number }> = {};
    filteredRecords.forEach(f => {
      const obs = getObservacoes(f);
      const mes = f.mes;
      const val = Number(f.valor) || 0;
      if (mes === lastMonth || mes === prevMonth) {
        if (!obsMap[obs]) {
          obsMap[obs] = { lastVal: 0, prevVal: 0, diff: 0, pct: 0 };
        }
        if (mes === lastMonth) obsMap[obs].lastVal += val;
        if (mes === prevMonth) obsMap[obs].prevVal += val;
      }
    });

    Object.keys(obsMap).forEach(obs => {
      const data = obsMap[obs];
      data.diff = data.lastVal - data.prevVal;
      if (data.prevVal > 0) {
        data.pct = ((data.lastVal - data.prevVal) / data.prevVal) * 100;
      } else if (data.lastVal > 0) {
        data.pct = 100;
      } else {
        data.pct = 0;
      }
    });

    let incVal = { name: 'Nenhum aumento', val: -Infinity, pct: 0, from: prevMonth, to: lastMonth };
    let incPct = { name: 'Nenhum aumento', val: 0, pct: -Infinity, from: prevMonth, to: lastMonth };
    let decVal = { name: 'Nenhuma queda', val: Infinity, pct: 0, from: prevMonth, to: lastMonth };
    let decPct = { name: 'Nenhuma queda', val: 0, pct: Infinity, from: prevMonth, to: lastMonth };

    Object.entries(obsMap).forEach(([obs, data]) => {
      if (data.diff > incVal.val) {
        incVal = { name: obs, val: data.diff, pct: data.pct, from: prevMonth, to: lastMonth };
      }
      if (data.pct > incPct.pct && data.diff > 0) {
        incPct = { name: obs, val: data.diff, pct: data.pct, from: prevMonth, to: lastMonth };
      }
      if (data.diff < decVal.val) {
        decVal = { name: obs, val: data.diff, pct: data.pct, from: prevMonth, to: lastMonth };
      }
      if (data.pct < decPct.pct && data.diff < 0) {
        decPct = { name: obs, val: data.diff, pct: data.pct, from: prevMonth, to: lastMonth };
      }
    });

    const incIncValid = (item: any) => (item.pct === -Infinity || item.pct <= 0 ? { name: 'Nenhum aumento', val: 0, pct: 0, from: item.from, to: item.to } : item);
    const decDecValid = (item: any) => (item.pct === Infinity || item.pct >= 0 ? { name: 'Nenhuma queda', val: 0, pct: 0, from: item.from, to: item.to } : item);

    return {
      maxIncVal: incVal.val === -Infinity || incVal.val <= 0 ? { name: 'Nenhum aumento', val: 0, pct: 0, from: prevMonth, to: lastMonth } : incVal,
      maxIncPct: incIncValid(incPct),
      maxDecVal: decVal.val === Infinity || decVal.val >= 0 ? { name: 'Nenhuma queda', val: 0, pct: 0, from: prevMonth, to: lastMonth } : decVal,
      maxDecPct: decDecValid(decPct),
    };
  }, [filteredRecords, monthsList]);

  // Highlights / Stats computation
  const highlights = useMemo(() => {
    if (filteredRecords.length === 0) {
      return {
        total: 0,
        monthlyAvg: 0,
        peakMonth: '-',
        peakValue: 0,
        lastMoMGrowth: 0,
        momComparisonLabel: 'Sem comparativo mensal'
      };
    }

    const monthTotals: Record<string, number> = {};
    let totalSum = 0;

    filteredRecords.forEach(f => {
      const val = Number(f.valor) || 0;
      totalSum += val;
      if (f.mes) {
        monthTotals[f.mes] = (monthTotals[f.mes] || 0) + val;
      }
    });

    const activeMonths = Object.keys(monthTotals);
    const monthlyAvg = activeMonths.length > 0 ? totalSum / activeMonths.length : 0;

    let peakMonth = '-';
    let peakValue = -1;
    Object.entries(monthTotals).forEach(([m, val]) => {
      if (val > peakValue) {
        peakValue = val;
        peakMonth = m;
      }
    });

    let lastMoMGrowth = 0;
    let momComparisonLabel = 'Apenas 1 mês no período';
    if (monthsList.length >= 2) {
      const lastMonth = monthsList[monthsList.length - 1];
      const prevMonth = monthsList[monthsList.length - 2];
      const valLast = monthTotals[lastMonth] || 0;
      const valPrev = monthTotals[prevMonth] || 0;
      momComparisonLabel = `${lastMonth} vs ${prevMonth}`;
      if (valPrev > 0) {
        lastMoMGrowth = ((valLast - valPrev) / valPrev) * 100;
      } else if (valLast > 0) {
        lastMoMGrowth = 100;
      }
    }

    return {
      total: totalSum,
      monthlyAvg,
      peakMonth,
      peakValue: peakValue === -1 ? 0 : peakValue,
      lastMoMGrowth,
      momComparisonLabel
    };
  }, [filteredRecords, monthsList]);

  // Monthly totals for Line Chart with MoM % variation
  const monthlyChartData = useMemo(() => {
    const map: Record<string, number> = {};
    monthsList.forEach(m => { map[m] = 0; });
    filteredRecords.forEach(f => {
      if (f.mes && f.valor) {
        map[f.mes] = (map[f.mes] || 0) + (Number(f.valor) || 0);
      }
    });

    return monthsList.map((m, idx) => {
      const valor = map[m] || 0;
      const prevValor = idx > 0 ? (map[monthsList[idx - 1]] || 0) : null;
      let momPct: number | null = null;
      if (prevValor !== null && prevValor > 0) {
        momPct = ((valor - prevValor) / prevValor) * 100;
      }
      return { mes: m, valor, momPct };
    });
  }, [filteredRecords, monthsList]);

  // Hierarchical Tree Structure (Tipo -> Classificacao -> Detalhes -> Observacoes)
  const hierarchyTree = useMemo(() => {
    const tree: Record<string, {
      total: number;
      monthly: Record<string, number>;
      classes: Record<string, {
        total: number;
        monthly: Record<string, number>;
        details: Record<string, {
          total: number;
          monthly: Record<string, number>;
          obsList: {
            observacao: string;
            total: number;
            monthly: Record<string, number>;
          }[];
        }>;
      }>;
    }> = {};

    filteredRecords.forEach(f => {
      const tipo = getTipo(f);
      const classificacao = getClassificacao(f);
      const detalhes = getDetalhes(f);
      const obs = getObservacoes(f);
      const mes = f.mes || 'Outros';
      const val = Number(f.valor) || 0;

      if (!tree[tipo]) {
        tree[tipo] = { total: 0, monthly: {}, classes: {} };
      }
      tree[tipo].total += val;
      tree[tipo].monthly[mes] = (tree[tipo].monthly[mes] || 0) + val;

      if (!tree[tipo].classes[classificacao]) {
        tree[tipo].classes[classificacao] = { total: 0, monthly: {}, details: {} };
      }
      tree[tipo].classes[classificacao].total += val;
      tree[tipo].classes[classificacao].monthly[mes] = (tree[tipo].classes[classificacao].monthly[mes] || 0) + val;

      if (!tree[tipo].classes[classificacao].details[detalhes]) {
        tree[tipo].classes[classificacao].details[detalhes] = { total: 0, monthly: {}, obsList: [] };
      }
      const detailNode = tree[tipo].classes[classificacao].details[detalhes];
      detailNode.total += val;
      detailNode.monthly[mes] = (detailNode.monthly[mes] || 0) + val;

      let obsNode = detailNode.obsList.find(o => o.observacao === obs);
      if (!obsNode) {
        obsNode = { observacao: obs, total: 0, monthly: {} };
        detailNode.obsList.push(obsNode);
      }
      obsNode.total += val;
      obsNode.monthly[mes] = (obsNode.monthly[mes] || 0) + val;
    });

    Object.values(tree).forEach(tipoNode => {
      Object.values(tipoNode.classes).forEach(classNode => {
        Object.values(classNode.details).forEach(detailNode => {
          detailNode.obsList.sort((a, b) => b.total - a.total);
        });
      });
    });

    return tree;
  }, [filteredRecords]);

  const toggleExpand = (
    setter: React.Dispatch<React.SetStateAction<Record<string, boolean>>>,
    key: string,
    defaultOpen = false
  ) => {
    setter(prev => {
      const current = prev[key] ?? defaultOpen;
      return { ...prev, [key]: !current };
    });
  };

  const handleTipoChange = (tipo: 'Despesa' | 'Receita') => {
    if (tipo === selectedTipo) return;
    setSelectedTipo(tipo);
    setSelectedClassifications([]);
    setSelectedDetalhes([]);
    setSelectedObservacoes([]);
    setSearchTerm('');
    setExpandedClass({});
    setExpandedDetail({});
    setExpandedTipo(prev => ({ ...prev, [tipo]: true }));
  };

  const handleClearSubFilters = () => {
    setSelectedClassifications([]);
    setSelectedDetalhes([]);
    setSelectedObservacoes([]);
    setSearchTerm('');
    setExpandedClass({});
    setExpandedDetail({});
  };

  const hasSubFilters =
    selectedClassifications.length > 0 ||
    selectedDetalhes.length > 0 ||
    selectedObservacoes.length > 0 ||
    searchTerm.trim() !== '';

  const isReceita = selectedTipo === 'Receita';
  const lineColor = isReceita ? '#10b981' : '#e11d48';

  const isMoMGood = isReceita
    ? highlights.lastMoMGrowth >= 0
    : highlights.lastMoMGrowth <= 0;

  return (
    <div className="space-y-8 animate-fade-in">
      {/* Header & Master / Cascading Filter Controls */}
      <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h3 className="text-lg font-black text-slate-900 uppercase tracking-tight flex items-center gap-2">
              <Layers className="w-5 h-5 text-blue-600" />
              Análise Multinível de Gestão (4 Níveis)
            </h3>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              Filtre por tipo Master (Custos ou Receitas) e selecione múltiplos itens em cada nível.
            </p>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            {hasSubFilters && (
              <button
                onClick={handleClearSubFilters}
                className="flex items-center gap-1.5 px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-xl text-xs font-bold transition-colors"
              >
                <X className="w-3.5 h-3.5" />
                Limpar Subfiltros
              </button>
            )}

            {/* Master Filter: Nível 1 (Somente Despesa ou Receita) */}
            <div className="flex items-center gap-1.5 bg-slate-100 p-1.5 rounded-2xl">
              <button
                onClick={() => handleTipoChange('Despesa')}
                className={cn(
                  "px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all",
                  selectedTipo === 'Despesa'
                    ? "bg-rose-600 text-white shadow-md"
                    : "text-slate-600 hover:text-slate-900"
                )}
              >
                Custos / Despesas
              </button>
              <button
                onClick={() => handleTipoChange('Receita')}
                className={cn(
                  "px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all",
                  selectedTipo === 'Receita'
                    ? "bg-emerald-600 text-white shadow-md"
                    : "text-slate-600 hover:text-slate-900"
                )}
              >
                Receitas
              </button>
            </div>
          </div>
        </div>

        {/* Cascading Level Multi-Select Filters Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-4 border-t border-slate-100">
          <div>
            <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1.5">
              Nível 2: Classificação
            </label>
            <MultiSelect
              options={classificationsList}
              selected={selectedClassifications}
              onChange={(sel) => {
                setSelectedClassifications(sel);
                setSelectedDetalhes([]);
                setSelectedObservacoes([]);
                setExpandedClass({});
                setExpandedDetail({});
              }}
              placeholder="Todas as Classificações"
            />
          </div>

          <div>
            <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1.5">
              Nível 3: Detalhes
            </label>
            <MultiSelect
              options={detalhesList}
              selected={selectedDetalhes}
              onChange={(sel) => {
                setSelectedDetalhes(sel);
                setSelectedObservacoes([]);
                setExpandedDetail({});
              }}
              placeholder="Todos os Detalhes"
            />
          </div>

          <div>
            <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1.5">
              Nível 4: Observações
            </label>
            <MultiSelect
              options={observacoesList}
              selected={selectedObservacoes}
              onChange={(sel) => setSelectedObservacoes(sel)}
              placeholder="Todas as Observações"
            />
          </div>

          <div>
            <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1.5">
              Busca por Texto
            </label>
            <div className="relative">
              <Search className="absolute left-3 top-3 w-3.5 h-3.5 text-slate-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Filtrar por nome, obs..."
                className="w-full pl-9 pr-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Dynamic Highlights Cards (8 Cards - Interactive) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div 
          onClick={handleClearSubFilters}
          className="bg-gradient-to-br from-blue-50 to-indigo-50/50 p-5 rounded-3xl border border-blue-100 shadow-xs cursor-pointer hover:scale-[1.02] active:scale-[0.98] transition-all group"
          title="Clique para limpar filtros e ver total geral"
        >
          <div className="flex items-center justify-between text-blue-600 mb-2">
            <span className="text-[10px] font-black uppercase tracking-widest">Total Acumulado</span>
            <span className="text-[9px] font-bold bg-blue-100 text-blue-800 px-2 py-0.5 rounded-full opacity-0 group-hover:opacity-100 transition-opacity">Limpar Filtros</span>
          </div>
          <h4 className="text-xl font-black text-slate-900 tabular-nums">{formatCurrency(highlights.total)}</h4>
          <p className="text-[10px] text-slate-500 font-bold mt-1 truncate" title={activeFilterPath}>
            {activeFilterPath}
          </p>
        </div>

        <div 
          onClick={handleClearSubFilters}
          className="bg-gradient-to-br from-emerald-50 to-teal-50/50 p-5 rounded-3xl border border-emerald-100 shadow-xs cursor-pointer hover:scale-[1.02] active:scale-[0.98] transition-all group"
          title="Clique para limpar filtros"
        >
          <div className="flex items-center justify-between text-emerald-600 mb-2">
            <span className="text-[10px] font-black uppercase tracking-widest">Média Mensal</span>
            <BarChart3 className="w-4 h-4" />
          </div>
          <h4 className="text-xl font-black text-slate-900 tabular-nums">{formatCurrency(highlights.monthlyAvg)}</h4>
          <p className="text-[10px] text-slate-500 font-bold mt-1">Média por mês com movimento</p>
        </div>

        <div 
          onClick={() => handleSelectPeakMonth(highlights.peakMonth)}
          className={cn(
            "p-5 rounded-3xl border shadow-xs bg-gradient-to-br cursor-pointer hover:scale-[1.02] active:scale-[0.98] transition-all group",
            selectedPeakMonthFilter === highlights.peakMonth
              ? "from-amber-100 to-orange-100 border-amber-400 ring-2 ring-amber-500 shadow-md"
              : "from-amber-50 to-orange-50/50 border-amber-100"
          )}
          title={`Clique para filtrar pelo mês de pico (${highlights.peakMonth})`}
        >
          <div className="flex items-center justify-between text-amber-600 mb-2">
            <span className="text-[10px] font-black uppercase tracking-widest">Mês de Maior Pico</span>
            <span className="text-[9px] font-bold bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full">
              {selectedPeakMonthFilter === highlights.peakMonth ? 'Filtrado ✕' : '🔍 Filtrar'}
            </span>
          </div>
          <h4 className="text-xl font-black text-slate-900 tabular-nums">{formatCurrency(highlights.peakValue)}</h4>
          <p className="text-[10px] text-amber-700 font-bold mt-1">Referência: {highlights.peakMonth}</p>
        </div>

        <div 
          onClick={handleClearSubFilters}
          className={cn(
            "p-5 rounded-3xl border shadow-xs bg-gradient-to-br cursor-pointer hover:scale-[1.02] active:scale-[0.98] transition-all group",
            isMoMGood
              ? "from-emerald-50 to-emerald-100/40 border-emerald-200 text-emerald-900"
              : "from-rose-50 to-rose-100/40 border-rose-200 text-rose-900"
          )}
          title="Clique para limpar filtros"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-black uppercase tracking-widest opacity-80">Variação Último Mês (MoM)</span>
            {highlights.lastMoMGrowth >= 0 ? <ArrowUpRight className="w-4 h-4" /> : <ArrowDownRight className="w-4 h-4" />}
          </div>
          <h4 className="text-xl font-black tabular-nums">
            {highlights.lastMoMGrowth > 0 ? `+${highlights.lastMoMGrowth.toFixed(1)}%` : `${highlights.lastMoMGrowth.toFixed(1)}%`}
          </h4>
          <p className="text-[10px] font-bold opacity-80 mt-1">{highlights.momComparisonLabel}</p>
        </div>

        <div 
          onClick={() => handleSelectObservationHighlight(momExtremes.maxIncVal.name)}
          className={cn(
            "p-5 rounded-3xl border shadow-xs bg-gradient-to-br cursor-pointer hover:scale-[1.02] active:scale-[0.98] transition-all group",
            selectedObservacoes.includes(momExtremes.maxIncVal.name)
              ? "from-violet-100 to-purple-100 border-violet-400 ring-2 ring-violet-500 shadow-md"
              : "from-violet-50 to-purple-50/50 border-violet-100"
          )}
          title={`Clique para filtrar pelo item: ${momExtremes.maxIncVal.name}`}
        >
          <div className="flex items-center justify-between text-violet-600 mb-2">
            <span className="text-[10px] font-black uppercase tracking-widest">Maior Aumento por Valor</span>
            <span className="text-[9px] font-bold bg-violet-100 text-violet-800 px-2 py-0.5 rounded-full">
              {selectedObservacoes.includes(momExtremes.maxIncVal.name) ? 'Filtrado ✕' : '🔍 Filtrar'}
            </span>
          </div>
          <h4 className="text-xs font-black text-slate-900 truncate" title={momExtremes.maxIncVal.name}>
            {momExtremes.maxIncVal.name}
          </h4>
          <p className="text-xs font-black text-violet-700 mt-1 tabular-nums">
            {momExtremes.maxIncVal.val > 0 ? `+${formatCurrency(momExtremes.maxIncVal.val)}` : 'R$ 0,00'}
            <span className="text-[9px] text-slate-400 block font-normal">{momExtremes.maxIncVal.from} ➔ {momExtremes.maxIncVal.to}</span>
          </p>
        </div>

        <div 
          onClick={() => handleSelectObservationHighlight(momExtremes.maxIncPct.name)}
          className={cn(
            "p-5 rounded-3xl border shadow-xs bg-gradient-to-br cursor-pointer hover:scale-[1.02] active:scale-[0.98] transition-all group",
            selectedObservacoes.includes(momExtremes.maxIncPct.name)
              ? "from-purple-100 to-indigo-100 border-purple-400 ring-2 ring-purple-500 shadow-md"
              : "from-purple-50 to-indigo-50/50 border-purple-100"
          )}
          title={`Clique para filtrar pelo item: ${momExtremes.maxIncPct.name}`}
        >
          <div className="flex items-center justify-between text-purple-600 mb-2">
            <span className="text-[10px] font-black uppercase tracking-widest">Maior Aumento por %</span>
            <span className="text-[9px] font-bold bg-purple-100 text-purple-800 px-2 py-0.5 rounded-full">
              {selectedObservacoes.includes(momExtremes.maxIncPct.name) ? 'Filtrado ✕' : '🔍 Filtrar'}
            </span>
          </div>
          <h4 className="text-xs font-black text-slate-900 truncate" title={momExtremes.maxIncPct.name}>
            {momExtremes.maxIncPct.name}
          </h4>
          <p className="text-xs font-black text-purple-700 mt-1 tabular-nums">
            {momExtremes.maxIncPct.pct > 0 ? `+${momExtremes.maxIncPct.pct.toFixed(1)}%` : '0%'}
            <span className="text-[9px] text-slate-400 block font-normal">{momExtremes.maxIncPct.from} ➔ {momExtremes.maxIncPct.to}</span>
          </p>
        </div>

        <div 
          onClick={() => handleSelectObservationHighlight(momExtremes.maxDecVal.name)}
          className={cn(
            "p-5 rounded-3xl border shadow-xs bg-gradient-to-br cursor-pointer hover:scale-[1.02] active:scale-[0.98] transition-all group",
            selectedObservacoes.includes(momExtremes.maxDecVal.name)
              ? "from-pink-100 to-rose-100 border-pink-400 ring-2 ring-pink-500 shadow-md"
              : "from-pink-50 to-rose-50/50 border-pink-100"
          )}
          title={`Clique para filtrar pelo item: ${momExtremes.maxDecVal.name}`}
        >
          <div className="flex items-center justify-between text-pink-600 mb-2">
            <span className="text-[10px] font-black uppercase tracking-widest">Maior Queda por Valor</span>
            <span className="text-[9px] font-bold bg-pink-100 text-pink-800 px-2 py-0.5 rounded-full">
              {selectedObservacoes.includes(momExtremes.maxDecVal.name) ? 'Filtrado ✕' : '🔍 Filtrar'}
            </span>
          </div>
          <h4 className="text-xs font-black text-slate-900 truncate" title={momExtremes.maxDecVal.name}>
            {momExtremes.maxDecVal.name}
          </h4>
          <p className="text-xs font-black text-pink-700 mt-1 tabular-nums">
            {momExtremes.maxDecVal.val < 0 ? formatCurrency(momExtremes.maxDecVal.val) : 'R$ 0,00'}
            <span className="text-[9px] text-slate-400 block font-normal">{momExtremes.maxDecVal.from} ➔ {momExtremes.maxDecVal.to}</span>
          </p>
        </div>

        <div 
          onClick={() => handleSelectObservationHighlight(momExtremes.maxDecPct.name)}
          className={cn(
            "p-5 rounded-3xl border shadow-xs bg-gradient-to-br cursor-pointer hover:scale-[1.02] active:scale-[0.98] transition-all group",
            selectedObservacoes.includes(momExtremes.maxDecPct.name)
              ? "from-rose-100 to-red-100 border-rose-400 ring-2 ring-rose-500 shadow-md"
              : "from-rose-50 to-red-50/50 border-rose-100"
          )}
          title={`Clique para filtrar pelo item: ${momExtremes.maxDecPct.name}`}
        >
          <div className="flex items-center justify-between text-rose-600 mb-2">
            <span className="text-[10px] font-black uppercase tracking-widest">Maior Queda por %</span>
            <span className="text-[9px] font-bold bg-rose-100 text-rose-800 px-2 py-0.5 rounded-full">
              {selectedObservacoes.includes(momExtremes.maxDecPct.name) ? 'Filtrado ✕' : '🔍 Filtrar'}
            </span>
          </div>
          <h4 className="text-xs font-black text-slate-900 truncate" title={momExtremes.maxDecPct.name}>
            {momExtremes.maxDecPct.name}
          </h4>
          <p className="text-xs font-black text-rose-700 mt-1 tabular-nums">
            {momExtremes.maxDecPct.pct < 0 ? `${momExtremes.maxDecPct.pct.toFixed(1)}%` : '0%'}
            <span className="text-[9px] text-slate-400 block font-normal">{momExtremes.maxDecPct.from} ➔ {momExtremes.maxDecPct.to}</span>
          </p>
        </div>
      </div>

      {/* Multi-Level Drill-Down Table */}
      <div className="bg-white rounded-3xl border border-slate-100 shadow-sm overflow-hidden">
        <div className="p-6 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-black text-slate-900 uppercase tracking-wider">Detalhamento Hierárquico</h4>
            <p className="text-xs text-slate-400">Nível 1 (Tipo) ➔ Nível 2 (Classificação) ➔ Nível 3 (Detalhes) ➔ Nível 4 (Observações)</p>
          </div>
          <span className="text-[11px] font-bold text-slate-500 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-100">
            {activeFilterPath}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-100 text-[10px] font-black text-slate-400 uppercase tracking-widest">
                <th className="py-4 px-6 min-w-[280px]">Hierarquia / Rubrica</th>
                <th className="py-4 px-4 text-right">Total Acumulado</th>
                {monthsList.map(m => (
                  <th key={m} className="py-4 px-4 text-right whitespace-nowrap">{m}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50 text-xs text-slate-800 font-medium">
              {Object.keys(hierarchyTree).length > 0 ? (
                Object.entries(hierarchyTree).map(([tipo, tipoNode]) => {
                  const isTipoOpen = expandedTipo[tipo] ?? true;
                  const sortedClasses = Object.entries(tipoNode.classes).sort((a, b) => b[1].total - a[1].total);

                  return (
                    <React.Fragment key={tipo}>
                      {/* LEVEL 1: TIPO */}
                      <tr 
                        onClick={() => toggleExpand(setExpandedTipo, tipo, true)}
                        className="bg-slate-100/70 hover:bg-slate-100 font-black cursor-pointer transition-colors"
                      >
                        <td className="py-3.5 px-6 flex items-center gap-2 text-slate-900 uppercase tracking-wider">
                          {isTipoOpen ? <ChevronDown className="w-4 h-4 text-slate-500" /> : <ChevronRight className="w-4 h-4 text-slate-500" />}
                          <span className={cn(
                            "px-2 py-0.5 rounded text-[10px]",
                            tipo === 'Receita' ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"
                          )}>
                            {tipo === 'Receita' ? 'Receita' : 'Custo / Despesa'}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right tabular-nums font-black text-slate-900">
                          {formatCurrency(tipoNode.total)}
                        </td>
                        {monthsList.map(m => (
                          <td key={m} className="py-3.5 px-4 text-right tabular-nums text-slate-700">
                            {formatCurrency(tipoNode.monthly[m] || 0)}
                          </td>
                        ))}
                      </tr>

                      {/* LEVEL 2: CLASSIFICAÇÃO */}
                      {isTipoOpen && sortedClasses.map(([classificacao, classNode]) => {
                        const classKey = `${tipo}__${classificacao}`;
                        const defaultClassOpen = selectedClassifications.length > 0 || searchTerm.trim() !== '';
                        const isClassOpen = expandedClass[classKey] ?? defaultClassOpen;
                        const sortedDetails = Object.entries(classNode.details).sort((a, b) => b[1].total - a[1].total);

                        return (
                          <React.Fragment key={classKey}>
                            <tr 
                              onClick={() => toggleExpand(setExpandedClass, classKey, defaultClassOpen)}
                              className="bg-slate-50/60 hover:bg-slate-50 font-bold cursor-pointer transition-colors border-t border-slate-100/60"
                            >
                              <td className="py-3 px-6 pl-12 flex items-center gap-2 text-slate-800">
                                {isClassOpen ? <ChevronDown className="w-3.5 h-3.5 text-slate-400" /> : <ChevronRight className="w-3.5 h-3.5 text-slate-400" />}
                                <span>{classificacao}</span>
                              </td>
                              <td className="py-3 px-4 text-right tabular-nums font-bold text-slate-800">
                                {formatCurrency(classNode.total)}
                              </td>
                              {monthsList.map(m => (
                                <td key={m} className="py-3 px-4 text-right tabular-nums text-slate-600">
                                  {formatCurrency(classNode.monthly[m] || 0)}
                                </td>
                              ))}
                            </tr>

                            {/* LEVEL 3: DETALHES */}
                            {isClassOpen && sortedDetails.map(([detalhes, detailNode]) => {
                              const detailKey = `${classKey}__${detalhes}`;
                              const defaultDetailOpen =
                                selectedDetalhes.length > 0 ||
                                selectedObservacoes.length > 0 ||
                                searchTerm.trim() !== '';
                              const isDetailOpen = expandedDetail[detailKey] ?? defaultDetailOpen;

                              return (
                                <React.Fragment key={detailKey}>
                                  <tr 
                                    onClick={() => toggleExpand(setExpandedDetail, detailKey, defaultDetailOpen)}
                                    className="bg-white hover:bg-slate-50/50 cursor-pointer transition-colors border-t border-slate-50"
                                  >
                                    <td className="py-2.5 px-6 pl-16 flex items-center gap-2 text-slate-700 font-medium">
                                      {isDetailOpen ? <ChevronDown className="w-3.5 h-3.5 text-slate-400" /> : <ChevronRight className="w-3.5 h-3.5 text-slate-400" />}
                                      <span className="uppercase text-[11px] font-bold text-slate-700">{detalhes}</span>
                                    </td>
                                    <td className="py-2.5 px-4 text-right tabular-nums font-semibold text-slate-700">
                                      {formatCurrency(detailNode.total)}
                                    </td>
                                    {monthsList.map(m => (
                                      <td key={m} className="py-2.5 px-4 text-right tabular-nums text-slate-500 text-[11px]">
                                        {formatCurrency(detailNode.monthly[m] || 0)}
                                      </td>
                                    ))}
                                  </tr>

                                  {/* LEVEL 4: OBSERVAÇÕES / LANÇAMENTOS */}
                                  {isDetailOpen && detailNode.obsList.map((obsItem, idx) => (
                                    <tr key={`${detailKey}__obs__${idx}`} className="bg-slate-50/30 text-[11px] text-slate-500 italic">
                                      <td className="py-2 px-6 pl-24 flex items-center gap-2">
                                        <span className={cn(
                                          "w-1.5 h-1.5 rounded-full",
                                          isReceita ? "bg-emerald-400" : "bg-rose-400"
                                        )}></span>
                                        <span className="not-italic">{obsItem.observacao}</span>
                                      </td>
                                      <td className="py-2 px-4 text-right tabular-nums font-medium text-slate-600">
                                        {formatCurrency(obsItem.total)}
                                      </td>
                                      {monthsList.map(m => (
                                        <td key={m} className="py-2 px-4 text-right tabular-nums text-slate-400">
                                          {formatCurrency(obsItem.monthly[m] || 0)}
                                        </td>
                                      ))}
                                    </tr>
                                  ))}
                                </React.Fragment>
                              );
                            })}
                          </React.Fragment>
                        );
                      })}
                    </React.Fragment>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={monthsList.length + 2} className="py-12 text-center text-slate-400 italic">
                    Nenhum registro financeiro encontrado para o filtro selecionado.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Month-by-Month Line Chart (Embaixo da tabela) */}
      <div className="bg-white rounded-3xl border border-slate-100 shadow-sm p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-black text-slate-900 uppercase tracking-wider flex items-center gap-2">
              <TrendingUp className={cn("w-4 h-4", isReceita ? "text-emerald-600" : "text-rose-600")} />
              Evolução Mês a Mês (Gráfico de Linhas)
            </h4>
            <p className="text-xs text-slate-400">
              Crescimento mensal referente a: <span className="font-semibold text-slate-600">{activeFilterPath}</span>
            </p>
          </div>
        </div>

        <div className="h-72 w-full pt-2">
          {monthlyChartData.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={monthlyChartData} margin={{ top: 16, right: 24, left: 8, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="mes"
                  tick={{ fill: '#64748b', fontSize: 11, fontWeight: 700 }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={formatCompactBRL}
                  tick={{ fill: '#64748b', fontSize: 11, fontWeight: 600 }}
                  axisLine={false}
                  tickLine={false}
                  width={76}
                />
                <Tooltip
                  content={({ active, payload, label }) => {
                    if (!active || !payload || !payload.length) return null;
                    const point = payload[0].payload as { mes: string; valor: number; momPct: number | null };
                    return (
                      <div className="bg-slate-900 text-white px-3.5 py-2.5 rounded-2xl shadow-xl border border-slate-700 text-xs space-y-1">
                        <div className="font-black text-slate-300 uppercase tracking-wider text-[10px]">{label}</div>
                        <div className="text-sm font-black tabular-nums">{formatCurrency(point.valor)}</div>
                        {point.momPct !== null && (
                          <div className={cn(
                            "text-[11px] font-bold tabular-nums",
                            (isReceita ? point.momPct >= 0 : point.momPct <= 0)
                              ? "text-emerald-400"
                              : "text-rose-400"
                          )}>
                            {point.momPct > 0 ? `+${point.momPct.toFixed(1)}%` : `${point.momPct.toFixed(1)}%`} vs mês anterior
                          </div>
                        )}
                      </div>
                    );
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="valor"
                  stroke={lineColor}
                  strokeWidth={3}
                  dot={{ r: 5, fill: '#ffffff', stroke: lineColor, strokeWidth: 2.5 }}
                  activeDot={{ r: 7, fill: lineColor, stroke: '#ffffff', strokeWidth: 2 }}
                />
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-full flex items-center justify-center text-slate-400 text-xs italic">
              Nenhum dado mensal para exibir no gráfico.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
