import React, { useMemo, useState, useEffect } from 'react';
import { 
  CreditCard, 
  DollarSign, 
  TrendingUp, 
  Percent, 
  Building2, 
  HelpCircle, 
  BookOpen,
  Edit3,
  X,
  ChevronRight,
  ChevronDown
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend
} from 'recharts';
import { FinancialRecord, BankTransaction, Sale } from '../types';
import { formatCurrency, cn } from '../lib/utils';
import { db } from '../lib/firebase';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { logAction } from '../lib/logs';

interface RevenueAnalysisProps {
  financial: FinancialRecord[];
  bank: BankTransaction[];
  sales?: Sale[];
  selectedMonths?: string[];
  userId?: string;
}

interface ChannelSummary {
  key: string;
  channel: string;
  category: 'Voucher' | 'Cartão' | 'Delivery' | 'PIX' | 'Outros';
  sold: number;
  received: number;
  diff: number;
  feePct: number;
  monthly: Record<string, { sold: number; received: number }>;
}

const CHANNELS_CONFIG = [
  { key: 'debito', name: 'Cartão de Débito', category: 'Cartão' },
  { key: 'credito', name: 'Cartão de Crédito', category: 'Cartão' },
  { key: 'voucher', name: 'Voucher', category: 'Voucher' },
  { key: 'ifood', name: 'iFood / Delivery', category: 'Delivery' },
  { key: 'pix', name: 'PIX (Vendas / QRS)', category: 'PIX' },
  { key: 'outros', name: 'Outras Receitas / Geral', category: 'Outros' },
];

const VOUCHER_SUBS = [
  { key: 'vr', name: 'VR Benefício' },
  { key: 'alelo', name: 'Alelo' },
  { key: 'pluxee', name: 'Pluxee / Sodexo' },
  { key: 'ticket', name: 'Ticket' },
];

export const RevenueAnalysis: React.FC<RevenueAnalysisProps> = ({ 
  financial = [], 
  bank = [], 
  sales = [],
  selectedMonths = [],
  userId 
}) => {
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>('todos');
  const [showGuidance, setShowGuidance] = useState<boolean>(false);
  const [showTransactionAudit, setShowTransactionAudit] = useState<boolean>(false);
  const [expandedVoucher, setExpandedVoucher] = useState<boolean>(false);

  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [savingKey, setSavingKey] = useState<string | null>(null);

  // Load overrides
  useEffect(() => {
    const loadOverrides = async () => {
      try {
        if (userId) {
          const docRef = doc(db, `${userId}/revenueOverrides`, 'config');
          const snap = await getDoc(docRef);
          if (snap.exists() && snap.data().map) {
            setOverrides(snap.data().map);
            return;
          }
        }
        const local = localStorage.getItem(`app_cache_revenue_overrides_${userId || 'default'}`);
        if (local) {
          setOverrides(JSON.parse(local));
        }
      } catch (err) {
        console.error('Error loading revenue overrides:', err);
      }
    };
    loadOverrides();
  }, [userId]);

  const saveOverrideToStore = async (txKey: string, newChannel: string) => {
    const updated = { ...overrides, [txKey]: newChannel };
    setOverrides(updated);
    setSavingKey(txKey);

    try {
      if (userId) {
        const docRef = doc(db, `${userId}/revenueOverrides`, 'config');
        await setDoc(docRef, { map: updated, updatedAt: new Date().toISOString() }, { merge: true });
      }
      localStorage.setItem(`app_cache_revenue_overrides_${userId || 'default'}`, JSON.stringify(updated));
      await logAction('Edição', 'Ajuste Faturamento', `Reclassificou transação para "${newChannel}"`, 'revenueOverrides', txKey, { newChannel });
    } catch (err) {
      console.error('Error saving override:', err);
    } finally {
      setTimeout(() => setSavingKey(null), 600);
    }
  };

  // Robust Month Normalizer strictly to MM/YYYY
  const normalizeMonthStr = (val: any): string => {
    if (!val) return '';
    const str = String(val).toLowerCase().trim();
    if (/^\d{2}\/\d{4}$/.test(str)) return str;

    const MONTH_MAP: Record<string, string> = {
      'jan': '01', 'fev': '02', 'mar': '03', 'abr': '04', 'mai': '05', 'jun': '06',
      'jul': '07', 'ago': '08', 'set': '09', 'out': '10', 'nov': '11', 'dez': '12',
      'janeiro': '01', 'fevereiro': '02', 'março': '03', 'abril': '04', 'maio': '05', 'junho': '06',
      'julho': '07', 'agosto': '08', 'setembro': '09', 'outubro': '10', 'novembro': '11', 'dezembro': '12'
    };

    const parts = str.split(/[\/\-\.\s]+/).filter(Boolean);
    if (parts.length >= 3) {
      if (parts[2].length === 4) {
        const m = MONTH_MAP[parts[1]?.replace('.', '')] || (Number(parts[1]) <= 12 ? parts[1].padStart(2, '0') : '');
        const y = parts[2];
        if (m && y) return `${m}/${y}`;
      } else if (parts[0].length === 4) {
        const y = parts[0];
        const m = MONTH_MAP[parts[1]?.replace('.', '')] || (Number(parts[1]) <= 12 ? parts[1].padStart(2, '0') : '');
        if (m && y) return `${m}/${y}`;
      }
    } else if (parts.length === 2) {
      const p0 = parts[0];
      const p1 = parts[1];
      if (p1.length === 4) {
        const m = MONTH_MAP[p0?.replace('.', '')] || (Number(p0) <= 12 ? p0.padStart(2, '0') : '');
        if (m) return `${m}/${p1}`;
      } else if (p0.length === 4) {
        const m = MONTH_MAP[p1?.replace('.', '')] || (Number(p1) <= 12 ? p1.padStart(2, '0') : '');
        if (m) return `${m}/${p0}`;
      }
    }
    return str;
  };

  const matchesSelectedMonth = (dateOrMonthStr: string): boolean => {
    if (!selectedMonths || selectedMonths.length === 0) return true;
    const norm = normalizeMonthStr(dateOrMonthStr);
    return selectedMonths.includes(dateOrMonthStr) || selectedMonths.includes(norm) || selectedMonths.some(m => dateOrMonthStr.includes(m));
  };

  const monthsList = useMemo(() => {
    const set = new Set<string>();
    sales.forEach(s => { if (s.mes) set.add(normalizeMonthStr(s.mes) || s.mes); });
    financial.forEach(f => { if (f.mes) set.add(normalizeMonthStr(f.mes) || f.mes); });
    bank.forEach(b => {
      if (b.data) {
        const norm = normalizeMonthStr(b.data);
        if (norm && norm.includes('/')) set.add(norm);
      }
    });
    if (set.size === 0) set.add('11/2026');
    return Array.from(set).filter(m => /^\d{2}\/\d{4}$/.test(m)).sort((a, b) => {
      const [mA, yA] = a.split('/').map(Number);
      const [mB, yB] = b.split('/').map(Number);
      return (yA * 12 + mA) - (yB * 12 + mB);
    });
  }, [sales, financial, bank]);

  const classifyBankEntry = (b: BankTransaction): string => {
    const signature = b.id || `${b.data}_${b.descricao}_${b.valor}`;
    if (overrides[signature]) {
      return overrides[signature];
    }

    const d = (b.descricao || '').toLowerCase();
    if (d.includes('dinheiro') || d.includes('especie') || d.includes('espécie') || d.includes('dep din')) return 'ignorar';
    if (d.includes('vr') || d.includes('vr benef')) return 'vr';
    if (d.includes('alelo')) return 'alelo';
    if (d.includes('pluxee') || d.includes('sodexo')) return 'pluxee';
    if (d.includes('ticket')) return 'ticket';
    if (d.includes('ifood')) return 'ifood';
    if (d.includes('pix') || d.includes('qrs')) return 'pix';
    if (d.includes('db') || d.includes('cd') || d.includes('debito')) return 'debito';
    if (d.includes('at') || d.includes('vc') || d.includes('credito') || d.includes('amex') || d.includes('master') || d.includes('visa') || d.includes('elo')) {
      if (d.includes('db') || d.includes('cd')) return 'debito';
      return 'credito';
    }
    return 'ignorar';
  };

  const classifyText = (text: string): string => {
    const t = (text || '').toLowerCase();
    if (t.includes('dinheiro') || t.includes('espécie') || t.includes('especie')) return 'ignorar';
    if (t.includes('débito') || t.includes('debito') || t.includes('db') || t.includes('cd')) return 'debito';
    if (t.includes('voucher') || t.includes('vr') || t.includes('alelo') || t.includes('pluxee') || t.includes('sodexo') || t.includes('ticket') || t.includes('beneficio')) return 'voucher';
    if (t.includes('ifood') || t.includes('delivery')) return 'ifood';
    if (t.includes('pix') || t.includes('qrs')) return 'pix';
    if (t.includes('crédito') || t.includes('credito') || t.includes('at') || t.includes('vc') || t.includes('master') || t.includes('visa') || t.includes('elo') || t.includes('amex')) return 'credito';
    return 'outros';
  };

  const activeMonths = useMemo(() => {
    if (!selectedMonths || selectedMonths.length === 0) return monthsList;
    return monthsList.filter(m => matchesSelectedMonth(m));
  }, [monthsList, selectedMonths]);

  // Process channel data
  const channelData = useMemo(() => {
    const map: Record<string, ChannelSummary> = {};

    CHANNELS_CONFIG.forEach(cfg => {
      map[cfg.key] = {
        key: cfg.key,
        channel: cfg.name,
        category: cfg.category as any,
        sold: 0,
        received: 0,
        diff: 0,
        feePct: 0,
        monthly: {}
      };
      monthsList.forEach(m => {
        map[cfg.key].monthly[m] = { sold: 0, received: 0 };
      });
    });

    const subVoucherMap: Record<string, ChannelSummary> = {};
    VOUCHER_SUBS.forEach(sub => {
      subVoucherMap[sub.key] = {
        key: sub.key,
        channel: sub.name,
        category: 'Voucher',
        sold: 0,
        received: 0,
        diff: 0,
        feePct: 0,
        monthly: {}
      };
      monthsList.forEach(m => {
        subVoucherMap[sub.key].monthly[m] = { sold: 0, received: 0 };
      });
    });

    // 1. Process Received from Bank Transactions (Extrato)
    bank.filter(b => (b.tipo || '').toLowerCase() === 'entrada').forEach(b => {
      if (selectedMonths && selectedMonths.length > 0 && b.data) {
        if (!matchesSelectedMonth(b.data)) return;
      }

      const mes = normalizeMonthStr(b.data) || monthsList[0] || '11/2026';
      const val = Number(b.valor) || 0;

      const matchedKey = classifyBankEntry(b);
      if (matchedKey === 'ignorar') return;

      if (['vr', 'alelo', 'pluxee', 'ticket'].includes(matchedKey)) {
        map['voucher'].received += val;
        if (!map['voucher'].monthly[mes]) map['voucher'].monthly[mes] = { sold: 0, received: 0 };
        map['voucher'].monthly[mes].received += val;

        subVoucherMap[matchedKey].received += val;
        if (!subVoucherMap[matchedKey].monthly[mes]) subVoucherMap[matchedKey].monthly[mes] = { sold: 0, received: 0 };
        subVoucherMap[matchedKey].monthly[mes].received += val;
      } else if (map[matchedKey]) {
        map[matchedKey].received += val;
        if (!map[matchedKey].monthly[mes]) {
          map[matchedKey].monthly[mes] = { sold: 0, received: 0 };
        }
        map[matchedKey].monthly[mes].received += val;
      }
    });

    // 2. Process Sold from Financial management records of type Receita (Faturamento)
    const receitaFinancial = financial.filter(f => f.tipo === 'Receita');
    const recordsToProcess = receitaFinancial.length > 0 ? receitaFinancial : sales;

    recordsToProcess.forEach(item => {
      const mesRaw = (item as any).mes || '';
      if (selectedMonths && selectedMonths.length > 0 && mesRaw) {
        if (!matchesSelectedMonth(mesRaw)) return;
      }

      const text = `${(item as any).classificacao || (item as any).categoria || ''} ${(item as any).detalhes || (item as any).nome || ''} ${(item as any).observacoes || (item as any).origem || ''}`;
      const lowerText = text.toLowerCase();
      if (lowerText.includes('dinheiro') || lowerText.includes('espécie') || lowerText.includes('especie')) return;

      const mes = normalizeMonthStr(mesRaw) || monthsList[0] || '11/2026';
      const val = Number((item as any).valor || (item as any).vendas || (item as any).total) || 0;

      let matchedKey = classifyText(text);
      if (matchedKey === 'ignorar') return;

      if (map[matchedKey]) {
        map[matchedKey].sold += val;
        if (!map[matchedKey].monthly[mes]) {
          map[matchedKey].monthly[mes] = { sold: 0, received: 0 };
        }
        map[matchedKey].monthly[mes].sold += val;
      }
    });

    // Distribute voucher sold proportionally across sub-channels based on bank received weights
    Object.keys(subVoucherMap).forEach(subKey => {
      const sub = subVoucherMap[subKey];
      let sSum = 0;
      let rSum = 0;
      Object.entries(sub.monthly).forEach(([m, mObj]) => {
        const totVoucherSoldForMonth = map['voucher'].monthly[m]?.sold || 0;
        const totVoucherRecForMonth = map['voucher'].monthly[m]?.received || 1;
        const subRecForMonth = mObj.received;
        const share = totVoucherRecForMonth > 0 ? subRecForMonth / totVoucherRecForMonth : 0.25;
        mObj.sold = totVoucherSoldForMonth * share;
        sSum += mObj.sold;
        rSum += mObj.received;
      });
      sub.sold = sSum;
      sub.received = rSum;
      sub.diff = sub.sold - sub.received;
      sub.feePct = sub.sold > 0 && sub.diff > 0 ? (sub.diff / sub.sold) * 100 : 0;
    });

    // 4. Compute totals and fees for main channels
    Object.values(map).forEach(item => {
      let sSum = 0;
      let rSum = 0;
      Object.values(item.monthly).forEach(mObj => {
        sSum += mObj.sold;
        rSum += mObj.received;
      });
      item.sold = sSum;
      item.received = rSum;
      item.diff = item.sold - item.received;
      if (item.sold > 0 && item.diff > 0) {
        item.feePct = (item.diff / item.sold) * 100;
      } else {
        item.feePct = 0;
      }
    });

    return {
      main: Object.values(map).filter(item => item.sold > 0 || item.received > 0),
      subVouchers: Object.values(subVoucherMap)
    };
  }, [sales, financial, bank, selectedMonths, monthsList, overrides]);

  const filteredChannels = useMemo(() => {
    if (selectedCategoryFilter === 'todos') return channelData.main;
    return channelData.main.filter(c => c.category === selectedCategoryFilter);
  }, [channelData, selectedCategoryFilter]);

  // Totals for filtered channels (respects category and period filters)
  const totals = useMemo(() => {
    let totalSold = 0;
    let totalReceived = 0;
    filteredChannels.forEach(c => {
      totalSold += c.sold;
      totalReceived += c.received;
    });
    const diff = totalSold - totalReceived;
    const avgFee = totalSold > 0 && diff > 0 ? (diff / totalSold) * 100 : 0;
    return { totalSold, totalReceived, diff, avgFee };
  }, [filteredChannels]);

  // Monthly chart data filtered by activeMonths and filteredChannels
  const monthlyChartData = useMemo(() => {
    return activeMonths.map(m => {
      let sold = 0;
      let received = 0;
      filteredChannels.forEach(c => {
        if (c.monthly[m]) {
          sold += c.monthly[m].sold;
          received += c.monthly[m].received;
        }
      });
      return {
        mes: m,
        Faturado: sold,
        Recebido: received,
        Taxa: sold > 0 && sold > received ? ((sold - received) / sold) * 100 : 0
      };
    });
  }, [activeMonths, filteredChannels]);

  const bankReceiptsList = useMemo(() => {
    return bank.filter(b => {
      if ((b.tipo || '').toLowerCase() !== 'entrada') return false;
      if (selectedMonths && selectedMonths.length > 0 && b.data) {
        if (!matchesSelectedMonth(b.data)) return false;
      }
      if (selectedCategoryFilter === 'todos') return true;

      const catKey = classifyBankEntry(b);
      if (catKey === 'ignorar') return false;

      let catName = 'Outros';
      if (['vr', 'alelo', 'pluxee', 'ticket'].includes(catKey)) catName = 'Voucher';
      else if (['credito', 'debito'].includes(catKey)) catName = 'Cartão';
      else if (catKey === 'ifood') catName = 'Delivery';
      else if (catKey === 'pix') catName = 'PIX';

      return catName === selectedCategoryFilter;
    });
  }, [bank, selectedMonths, selectedCategoryFilter, overrides]);

  return (
    <div className="space-y-8 animate-fade-in pb-24">
      {/* Header Banner */}
      <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="px-2.5 py-0.5 bg-emerald-100 text-emerald-800 rounded-md text-[10px] font-black uppercase tracking-wider">
              Análise de Faturamento & Recebimentos (Maquininha & Delivery)
            </span>
          </div>
          <h3 className="text-xl font-black text-slate-900 uppercase tracking-tight flex items-center gap-2">
            <CreditCard className="w-6 h-6 text-emerald-600" />
            Confronto de Extrato Bancário
          </h3>
          <p className="text-xs text-slate-500 font-medium mt-0.5">
            Sem dinheiro em espécie. Foco total em Cartão (Crédito/Débito), Vouchers, iFood e PIX vs Extrato.
          </p>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <button
            type="button"
            onClick={() => setShowTransactionAudit(!showTransactionAudit)}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-1.5 cursor-pointer shadow-sm"
          >
            <Edit3 className="w-4 h-4" />
            <span>Auditar Recebimentos ({bankReceiptsList.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setShowGuidance(!showGuidance)}
            className="px-4 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <BookOpen className="w-4 h-4" />
            <span>Guia</span>
          </button>
        </div>
      </div>

      {/* Transaction Audit Modal / Drawer */}
      {showTransactionAudit && (
        <div className="bg-white rounded-3xl p-6 border-2 border-emerald-500/30 shadow-2xl space-y-6">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <div>
              <h4 className="text-sm font-black uppercase tracking-wider text-slate-900">Auditoria e Ajuste de Recebimentos do Extrato</h4>
              <p className="text-xs text-slate-500">Reclassifique qualquer entrada bancária. A alteração é salva permanentemente.</p>
            </div>
            <button
              onClick={() => setShowTransactionAudit(false)}
              className="p-2 hover:bg-slate-100 text-slate-500 rounded-xl cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="max-h-[450px] overflow-y-auto space-y-3 pr-2">
            {bankReceiptsList.map((tx, idx) => {
              const signature = tx.id || `${tx.data}_${tx.descricao}_${tx.valor}`;
              const currentCat = classifyBankEntry(tx);

              return (
                <div key={signature + idx} className="bg-slate-50/80 p-4 rounded-2xl border border-slate-200/80 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-black bg-slate-200 text-slate-700 px-2 py-0.5 rounded">{tx.data}</span>
                      <span className="text-emerald-600 font-black text-xs">+ {formatCurrency(tx.valor)}</span>
                    </div>
                    <p className="text-xs font-bold text-slate-900 uppercase max-w-lg">{tx.descricao}</p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <select
                      value={currentCat}
                      onChange={(e) => saveOverrideToStore(signature, e.target.value)}
                      className={cn(
                        "text-xs font-black uppercase rounded-xl px-3 py-2 border cursor-pointer",
                        currentCat === 'ignorar' ? "bg-rose-100 text-rose-800 border-rose-200" :
                        "bg-emerald-100 text-emerald-800 border-emerald-200"
                      )}
                    >
                      <option value="credito">Cartão de Crédito</option>
                      <option value="debito">Cartão de Débito</option>
                      <option value="vr">VR Benefício</option>
                      <option value="alelo">Alelo</option>
                      <option value="pluxee">Pluxee / Sodexo</option>
                      <option value="ticket">Ticket</option>
                      <option value="ifood">iFood</option>
                      <option value="pix">PIX</option>
                      <option value="ignorar">🚫 Ignorar (Não é Faturamento)</option>
                    </select>

                    {savingKey === signature && (
                      <span className="text-[10px] font-bold text-emerald-600 animate-pulse">Salvo!</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Guidance Panel */}
      {showGuidance && (
        <div className="bg-gradient-to-r from-blue-900 to-indigo-900 text-white rounded-3xl p-7 shadow-xl space-y-4 relative overflow-hidden">
          <div className="flex items-center justify-between">
            <h4 className="text-base font-black uppercase tracking-wider flex items-center gap-2">
              <HelpCircle className="w-5 h-5 text-blue-400" />
              Orientações de Classificação
            </h4>
            <button
              onClick={() => setShowGuidance(false)}
              className="text-white/60 hover:text-white text-xs font-bold uppercase cursor-pointer"
            >
              Fechar [X]
            </button>
          </div>
          <p className="text-xs text-blue-100 leading-relaxed">
            As vendas em dinheiro foram desconsideradas tanto no faturamento quanto no extrato. A análise confronta exclusivamente os recebimentos de maquininha e delivery mês a mês.
          </p>
        </div>
      )}

      {/* Summary Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-gradient-to-br from-emerald-50 to-teal-50/50 p-5 rounded-3xl border border-emerald-100 shadow-xs">
          <div className="flex items-center justify-between text-emerald-600 mb-2">
            <span className="text-[10px] font-black uppercase tracking-widest">Total Faturado (Maquininha/Delivery)</span>
            <DollarSign className="w-4 h-4" />
          </div>
          <h4 className="text-xl font-black text-slate-900 tabular-nums">{formatCurrency(totals.totalSold)}</h4>
          <p className="text-[10px] text-emerald-700 font-bold mt-1">Sem dinheiro em espécie</p>
        </div>

        <div className="bg-gradient-to-br from-blue-50 to-indigo-50/50 p-5 rounded-3xl border border-blue-100 shadow-xs">
          <div className="flex items-center justify-between text-blue-600 mb-2">
            <span className="text-[10px] font-black uppercase tracking-widest">Total Recebido (Extrato)</span>
            <Building2 className="w-4 h-4" />
          </div>
          <h4 className="text-xl font-black text-slate-900 tabular-nums">{formatCurrency(totals.totalReceived)}</h4>
          <p className="text-[10px] text-blue-700 font-bold mt-1">Créditos bancários efetivos</p>
        </div>

        <div className="bg-gradient-to-br from-amber-50 to-orange-50/50 p-5 rounded-3xl border border-amber-100 shadow-xs">
          <div className="flex items-center justify-between text-amber-600 mb-2">
            <span className="text-[10px] font-black uppercase tracking-widest">Diferença / Taxas (R$)</span>
            <TrendingUp className="w-4 h-4" />
          </div>
          <h4 className="text-xl font-black text-slate-900 tabular-nums">{formatCurrency(totals.diff)}</h4>
          <p className="text-[10px] text-amber-700 font-bold mt-1">Descontos de taxas (MDR)</p>
        </div>

        <div className="bg-gradient-to-br from-purple-50 to-pink-50/50 p-5 rounded-3xl border border-purple-100 shadow-xs">
          <div className="flex items-center justify-between text-purple-600 mb-2">
            <span className="text-[10px] font-black uppercase tracking-widest">Taxa Média Efetiva (MDR)</span>
            <Percent className="w-4 h-4" />
          </div>
          <h4 className="text-xl font-black text-slate-900 tabular-nums">{totals.avgFee.toFixed(2)}%</h4>
          <p className="text-[10px] text-purple-700 font-bold mt-1">Desconto médio nas operadoras</p>
        </div>
      </div>

      {/* Category Filter Tabs */}
      <div className="flex items-center gap-2 bg-slate-100 p-1.5 rounded-2xl w-fit flex-wrap">
        {['todos', 'Voucher', 'Cartão', 'Delivery', 'PIX'].map(cat => (
          <button
            key={cat}
            onClick={() => setSelectedCategoryFilter(cat)}
            className={cn(
              "px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer",
              selectedCategoryFilter === cat
                ? "bg-emerald-600 text-white shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            )}
          >
            {cat === 'todos' ? 'Todas as Categorias' : cat}
          </button>
        ))}
      </div>

      {/* Main Channels Table */}
      <div className="bg-white rounded-3xl border border-slate-100 shadow-sm overflow-hidden">
        <div className="p-6 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h4 className="text-sm font-black text-slate-900 uppercase tracking-wider">Confronto Faturamento vs Extrato Bancário</h4>
            <p className="text-xs text-slate-400">Cartão de Crédito, Débito, Vouchers, iFood e PIX</p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-100 text-[10px] font-black text-slate-400 uppercase tracking-widest">
                <th className="py-4 px-6 min-w-[220px]">Forma / Canal de Pagamento</th>
                <th className="py-4 px-4 text-center">Categoria</th>
                <th className="py-4 px-4 text-right">Faturado (Vendido)</th>
                <th className="py-4 px-4 text-right">Recebido (Extrato)</th>
                <th className="py-4 px-4 text-right">Diferença (R$)</th>
                <th className="py-4 px-4 text-right">Taxa Efetiva (%)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50 text-xs text-slate-800 font-medium">
              {filteredChannels.length > 0 ? (
                filteredChannels.map((c) => {
                  const isVoucher = c.key === 'voucher';
                  return (
                    <React.Fragment key={c.key}>
                      <tr className="hover:bg-slate-50/60 transition-colors">
                        <td className="py-4 px-6 font-bold text-slate-900 flex items-center gap-2">
                          <span className={cn(
                            "w-2 h-2 rounded-full",
                            c.category === 'Voucher' ? "bg-amber-500" :
                            c.category === 'Cartão' ? "bg-blue-500" :
                            c.category === 'Delivery' ? "bg-rose-500" : "bg-emerald-500"
                          )}></span>
                          {isVoucher && (
                            <button
                              onClick={() => setExpandedVoucher(!expandedVoucher)}
                              className="p-1 hover:bg-slate-200/60 rounded-lg text-slate-500 transition-all cursor-pointer"
                              title="Expandir / Recolher operadoras"
                            >
                              {expandedVoucher ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                            </button>
                          )}
                          <span>{c.channel}</span>
                        </td>
                        <td className="py-4 px-4 text-center">
                          <span className={cn(
                            "px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider",
                            c.category === 'Voucher' ? "bg-amber-100 text-amber-800" :
                            c.category === 'Cartão' ? "bg-blue-100 text-blue-800" :
                            c.category === 'Delivery' ? "bg-rose-100 text-rose-800" : "bg-emerald-100 text-emerald-800"
                          )}>
                            {c.category}
                          </span>
                        </td>
                        <td className="py-4 px-4 text-right tabular-nums font-bold text-slate-900">{formatCurrency(c.sold)}</td>
                        <td className="py-4 px-4 text-right tabular-nums font-bold text-blue-700">{formatCurrency(c.received)}</td>
                        <td className="py-4 px-4 text-right tabular-nums font-semibold text-amber-700">{formatCurrency(c.diff)}</td>
                        <td className="py-4 px-4 text-right tabular-nums font-black text-purple-700">
                          {c.feePct > 0 ? `${c.feePct.toFixed(2)}%` : '0.00%'}
                        </td>
                      </tr>

                      {/* Expanded Sub-channels for Voucher */}
                      {isVoucher && expandedVoucher && channelData.subVouchers.map((sub) => (
                        <tr key={sub.key} className="bg-slate-50/70 hover:bg-slate-100/60 transition-colors border-t border-slate-100">
                          <td className="py-3 px-6 pl-14 font-semibold text-slate-700 flex items-center gap-2">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-400"></span>
                            <span>↳ {sub.channel}</span>
                          </td>
                          <td className="py-3 px-4 text-center">
                            <span className="px-2 py-0.5 rounded text-[9px] font-black uppercase bg-amber-50 text-amber-700 border border-amber-200">
                              Operadora
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums font-semibold text-slate-700">{formatCurrency(sub.sold)}</td>
                          <td className="py-3 px-4 text-right tabular-nums font-semibold text-blue-600">{formatCurrency(sub.received)}</td>
                          <td className="py-3 px-4 text-right tabular-nums text-slate-600">{formatCurrency(sub.diff)}</td>
                          <td className="py-3 px-4 text-right tabular-nums font-bold text-purple-600">
                            {sub.feePct > 0 ? `${sub.feePct.toFixed(2)}%` : '0.00%'}
                          </td>
                        </tr>
                      ))}
                    </React.Fragment>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400 italic">
                    Nenhum dado encontrado para os filtros selecionados.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Month-by-Month Evolution Chart */}
      <div className="bg-white rounded-3xl border border-slate-100 shadow-sm p-6 space-y-4">
        <div>
          <h4 className="text-sm font-black text-slate-900 uppercase tracking-wider flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-emerald-600" />
            Evolução Mensal: Faturado vs Recebido (Extrato)
          </h4>
          <p className="text-xs text-slate-400">Comparativo mês a mês consolidado</p>
        </div>

        <div className="h-72 w-full pt-2">
          {monthlyChartData.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyChartData} margin={{ top: 16, right: 24, left: 8, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="mes" tick={{ fill: '#64748b', fontSize: 11, fontWeight: 700 }} axisLine={{ stroke: '#cbd5e1' }} tickLine={false} />
                <YAxis tickFormatter={(v) => `R$ ${(v / 1000).toFixed(0)}k`} tick={{ fill: '#64748b', fontSize: 11, fontWeight: 600 }} axisLine={false} tickLine={false} width={64} />
                <Tooltip
                  content={({ active, payload, label }) => {
                    if (!active || !payload || !payload.length) return null;
                    const data = payload[0].payload;
                    return (
                      <div className="bg-slate-900 text-white px-3.5 py-2.5 rounded-2xl shadow-xl border border-slate-700 text-xs space-y-1">
                        <div className="font-black text-slate-300 uppercase tracking-wider text-[10px]">{label}</div>
                        <div className="text-emerald-400 font-bold">Faturado: {formatCurrency(data.Faturado)}</div>
                        <div className="text-blue-400 font-bold">Recebido: {formatCurrency(data.Recebido)}</div>
                        <div className="text-purple-400 font-bold">Taxa Média: {data.Taxa.toFixed(2)}%</div>
                      </div>
                    );
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '11px', fontWeight: 'bold' }} />
                <Bar dataKey="Faturado" fill="#10b981" radius={[6, 6, 0, 0]} />
                <Bar dataKey="Recebido" fill="#3b82f6" radius={[6, 6, 0, 0]} />
              </BarChart>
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
