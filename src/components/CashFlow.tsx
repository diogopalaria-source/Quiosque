import React, { useMemo, useState } from 'react';
import { 
  ArrowUpCircle, 
  ArrowDownCircle, 
  Search, 
  Calendar,
  ChevronDown,
  ChevronUp,
  CreditCard,
  ShoppingBag,
  UtensilsCrossed,
  Clock,
  Check, 
  Trash2, 
  X, 
  Bookmark, 
  CalendarRange, 
  Filter, 
  Undo2, 
  ListOrdered, 
  CheckCircle, 
  Activity, 
  Sparkles,
  RefreshCcw,
  Plus,
  HelpCircle,
  FolderOpen,
  Layers
} from 'lucide-react';
import { BankTransaction, FinancialRecord, Sale } from '../types';
import { formatCurrency, cn } from '../lib/utils';
import { motion, AnimatePresence } from 'motion/react';
import { collection, doc, addDoc, updateDoc, deleteDoc, getDocs, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { logAction } from '../lib/logs';
import { MultiLevelAnalysis } from './MultiLevelAnalysis';
import { RevenueAnalysis } from './RevenueAnalysis';

interface CashFlowProps {
  bank: BankTransaction[];
  financial: FinancialRecord[];
  sales?: Sale[];
  dataPath: string;
  selectedMonths?: string[];
}

type ViewMode = 'daily' | 'weekly' | 'monthly';
type TabMode = 'analysis' | 'revenue' | 'multilevel';
type ReconcileSubTab = 'debits' | 'credits' | 'history';

export const CashFlow: React.FC<CashFlowProps> = ({ bank, financial = [], sales = [], dataPath, selectedMonths = [] }) => {
  const filteredFinancialRecords = useMemo(() => {
    if (!selectedMonths || selectedMonths.length === 0) return financial;
    return financial.filter(f => !f.mes || selectedMonths.includes(f.mes));
  }, [financial, selectedMonths]);

  const filteredBank = useMemo(() => {
    if (!selectedMonths || selectedMonths.length === 0) return bank;
    return bank.filter(b => {
      if (!b.data || !b.data.includes('/')) return true;
      const parts = b.data.split('/');
      if (parts.length >= 3) {
        const m = `${parts[1]}/${parts[2]}`;
        return selectedMonths.includes(m);
      }
      return true;
    });
  }, [bank, selectedMonths]);
  const [searchTerm, setSearchTerm] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>('daily');
  const [expandedDates, setExpandedDates] = useState<Record<string, boolean>>({});
  
  // Navigation State
  const [activeTab, setActiveTab] = useState<TabMode>('analysis');
  const [reconcileTab, setReconcileTab] = useState<ReconcileSubTab>('debits');

  // Input states for row-by-row debit reconciliation
  const [debitMonths, setDebitMonths] = useState<Record<string, string>>({});
  const [debitClassifications, setDebitClassifications] = useState<Record<string, string>>({});
  const [debitSubcategorySelections, setDebitSubcategorySelections] = useState<Record<string, string>>({});
  const [debitCustomDetails, setDebitCustomDetails] = useState<Record<string, string>>({});
  const [debitSavings, setDebitSavings] = useState<Record<string, boolean>>({});
  const [deletingTxId, setDeletingTxId] = useState<string | null>(null);

  // Type definition and state for desmembrar (split) debits
  interface SplitItem {
    classification: string;
    subcategorySelection: string;
    customDetails: string;
    valor: number;
  }
  const [splitStates, setSplitStates] = useState<Record<string, SplitItem[]>>({});

  // Input states for grouped credit reconciliation
  const [selectedCreditIds, setSelectedCreditIds] = useState<Record<string, boolean>>({});
  const [creditGroupMonth, setCreditGroupMonth] = useState('');
  const [creditGroupSubcategorySel, setCreditGroupSubcategorySel] = useState('');
  const [creditGroupCustomDetails, setCreditGroupCustomDetails] = useState('');
  const [isSavingCreditGroup, setIsSavingCreditGroup] = useState(false);
  const [creditGroupMessage, setCreditGroupMessage] = useState<string | null>(null);

  // General feedback status messages
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);

  const toggleDate = (date: string) => {
    setExpandedDates(prev => ({ ...prev, [date]: !prev[date] }));
  };

  const parseDate = (d: string) => {
    if (!d) return new Date();
    const [day, month, year] = d.split('/').map(Number);
    return new Date(year, month - 1, day);
  };

  const getMonthFromDateStr = (dateStr: string) => {
    if (!dateStr || !dateStr.includes('/')) return '';
    const parts = dateStr.split('/');
    if (parts.length >= 3) {
      return `${parts[1]}/${parts[2]}`;
    }
    return '';
  };

  const getWeekNumber = (date: Date) => {
    const firstDayOfYear = new Date(date.getFullYear(), 0, 1);
    const pastDaysOfYear = (date.getTime() - firstDayOfYear.getTime()) / 86400000;
    return Math.ceil((pastDaysOfYear + firstDayOfYear.getDay() + 1) / 7);
  };

  const getWeekRange = (date: Date) => {
    const start = new Date(date);
    start.setDate(date.getDate() - date.getDay()); // Domingo
    const end = new Date(start);
    end.setDate(start.getDate() + 6); // Sábado
    
    const fmt = (d: Date) => d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
    return {
      key: `W-${start.getFullYear()}-${(start.getMonth() + 1).toString().padStart(2, '0')}-${start.getDate().toString().padStart(2, '0')}`,
      label: `Semana de ${fmt(start)} à ${fmt(end)}`
    };
  };

  // Generate Month Dropdown Options (e.g. "04/2026", "05/2026", ...)
  const monthOptions = useMemo(() => {
    const options = new Set<string>();
    
    // Add current/neighbor months dynamically
    const now = new Date();
    for (let i = -6; i <= 3; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const y = d.getFullYear();
      options.add(`${m}/${y}`);
    }

    // Add months from existing data to make sure any previous months are selectable
    financial.forEach(f => {
      if (f.mes) options.add(f.mes);
    });

    bank.forEach(b => {
      const m = getMonthFromDateStr(b.data);
      if (m) options.add(m);
    });

    return Array.from(options).sort((a, b) => {
      const partsA = String(a || '').split('/');
      const partsB = String(b || '').split('/');
      const mA = Number(partsA[0]) || 0;
      const yA = Number(partsA[1]) || 0;
      const mB = Number(partsB[0]) || 0;
      const yB = Number(partsB[1]) || 0;
      return (yB * 12 + mB) - (yA * 12 + mA); // Descending order
    });
  }, [bank, financial]);

  // Set default group month
  React.useEffect(() => {
    if (monthOptions.length > 0 && !creditGroupMonth) {
      setCreditGroupMonth(monthOptions[0]);
    }
  }, [monthOptions, creditGroupMonth]);

  // Helper to determine if a date is on or before April 30th (30/04/2026 or older years)
  const isAutoReconciled = (dateStr: string) => {
    if (!dateStr || !dateStr.includes('/')) return false;
    const parts = dateStr.split('/');
    if (parts.length >= 3) {
      const day = parseInt(parts[0], 10);
      const month = parseInt(parts[1], 10);
      const year = parseInt(parts[2], 10);
      if (!isNaN(day) && !isNaN(month) && !isNaN(year)) {
        if (year < 2026) return true;
        if (year === 2026 && month <= 4) return true;
      }
    }
    return false;
  };

  // Unique Classifications from financial records (with standard defaults)
  const uniqueClassifications = useMemo(() => {
    const categories = new Set<string>();
    categories.add('Custo Recorrente');
    categories.add('Custo Variável');
    categories.add('Investimento');
    
    financial.forEach(f => {
      if (f.tipo === 'Despesa' && f.classificacao) {
        categories.add(f.classificacao.trim());
      }
    });

    return Array.from(categories).sort();
  }, [financial]);

  // Specific Subcategories (Detalhes) mapped to each classification group
  const classificationSubcategories = useMemo(() => {
    const map: Record<string, Set<string>> = {};
    
    financial.forEach(f => {
      if (f.tipo === 'Despesa' && f.classificacao && f.detalhes) {
        const cl = f.classificacao.trim();
        const det = f.detalhes.trim().toUpperCase();
        if (det) {
          if (!map[cl]) {
            map[cl] = new Set<string>();
          }
          map[cl].add(det);
        }
      }
    });

    // Preset standard fallbacks for classic groups
    const defaults: Record<string, string[]> = {
      'Custo Recorrente': ['ALUGUEL', 'ENERGIA', 'AGUA', 'INTERNET', 'PRO LABORE', 'CONTABILIDADE', 'SISTEMA', 'CONDOMINIO'],
      'Custo Variável': ['EMBALAGENS', 'MERCADORIA', 'IMPOSTOS', 'TAXAS CARTAO', 'COMISSOES', 'MANUTENCAO', 'LOGISTICA'],
      'Investimento': ['MAQUINAS', 'REFORMA', 'MOBILIARIO', 'EQUIPAMENTOS', 'MARKETING']
    };

    Object.keys(defaults).forEach(cl => {
      if (!map[cl]) {
        map[cl] = new Set<string>();
      }
      defaults[cl].forEach(det => map[cl].add(det));
    });

    const finalMap: Record<string, string[]> = {};
    Object.keys(map).forEach(cl => {
      const list = Array.from(map[cl]).sort();
      if (!list.includes('OUTROS')) {
        list.push('OUTROS');
      }
      finalMap[cl] = list;
    });

    return finalMap;
  }, [financial]);

  // All unique Details (Subcategories) from Expense records in Financial collection
  const allFinancialExpenseDetails = useMemo(() => {
    const set = new Set<string>();
    
    financial.forEach(f => {
      if (f.tipo === 'Despesa' && f.detalhes) {
        set.add(f.detalhes.trim().toUpperCase());
      }
    });

    // Preset standard fallbacks for classic groups
    const defaults = [
      'ALUGUEL', 'ENERGIA', 'AGUA', 'INTERNET', 'PRO LABORE', 'CONTABILIDADE', 'SISTEMA', 'CONDOMINIO',
      'EMBALAGENS', 'MERCADORIA', 'IMPOSTOS', 'TAXAS CARTAO', 'COMISSOES', 'MANUTENCAO', 'LOGISTICA',
      'MAQUINAS', 'REFORMA', 'MOBILIARIO', 'EQUIPAMENTOS', 'MARKETING'
    ];
    defaults.forEach(d => set.add(d));

    const list = Array.from(set).sort();
    if (!list.includes('OUTROS')) {
      list.push('OUTROS');
    }
    return list;
  }, [financial]);

  // Map expense details to their known classification from financial records
  const expenseDetailToClassification = useMemo(() => {
    const map: Record<string, string> = {
      // Defaults
      'ALUGUEL': 'Custo Recorrente',
      'ENERGIA': 'Custo Recorrente',
      'AGUA': 'Custo Recorrente',
      'INTERNET': 'Custo Recorrente',
      'PRO LABORE': 'Custo Recorrente',
      'CONTABILIDADE': 'Custo Recorrente',
      'SISTEMA': 'Custo Recorrente',
      'CONDOMINIO': 'Custo Recorrente',
      'EMBALAGENS': 'Custo Variável',
      'MERCADORIA': 'Custo Variável',
      'IMPOSTOS': 'Custo Variável',
      'TAXAS CARTAO': 'Custo Variável',
      'COMISSOES': 'Custo Variável',
      'MANUTENCAO': 'Custo Variável',
      'LOGISTICA': 'Custo Variável',
      'MAQUINAS': 'Investimento',
      'REFORMA': 'Investimento',
      'MOBILIARIO': 'Investimento',
      'EQUIPAMENTOS': 'Investimento',
      'MARKETING': 'Investimento'
    };

    // Overlay database records
    financial.forEach(f => {
      if (f.tipo === 'Despesa' && f.classificacao && f.detalhes) {
        map[f.detalhes.trim().toUpperCase()] = f.classificacao.trim();
      }
    });

    return map;
  }, [financial]);

  // Specific Subcategories (Detalhes) for Credits/Revenues
  const creditSubcategories = useMemo(() => {
    const set = new Set<string>();
    
    financial.forEach(f => {
      if (f.tipo === 'Receita' && f.detalhes) {
        set.add(f.detalhes.trim().toUpperCase());
      }
    });

    const defaults = ['FATURAMENTO MAQUININHA', 'FATURAMENTO PIX', 'FATURAMENTO IFOOD', 'OUTROS FATURAMENTOS'];
    defaults.forEach(d => set.add(d));

    const list = Array.from(set).sort();
    if (!list.includes('OUTROS')) {
      list.push('OUTROS');
    }
    return list;
  }, [financial]);



  // General Statistics of the BANK transactions list passed
  const stats = useMemo(() => {
    const entries = bank.filter(t => t.tipo === 'Entrada').reduce((sum, t) => sum + t.valor, 0);
    const exits = bank.filter(t => t.tipo === 'Saída').reduce((sum, t) => sum + t.valor, 0);
    return {
      entries,
      exits,
      balance: entries - exits
    };
  }, [bank]);

  // List of unreconciled and reconciled transactions (excluding dates on or before April 30th)
  const unreconciledDebits = useMemo(() => {
    return bank.filter(t => t.tipo === 'Saída' && t.reconciled !== true && !isAutoReconciled(t.data));
  }, [bank]);

  const unreconciledCredits = useMemo(() => {
    return bank.filter(t => t.tipo === 'Entrada' && t.reconciled !== true && !isAutoReconciled(t.data));
  }, [bank]);

  const reconciledTransactions = useMemo(() => {
    return bank.filter(t => t.reconciled === true || isAutoReconciled(t.data));
  }, [bank]);

  // Subtotals for bank statement reconciliations
  const unreconciledTotals = useMemo(() => {
    const debitsValue = unreconciledDebits.reduce((sum, t) => sum + t.valor, 0);
    const creditsValue = unreconciledCredits.reduce((sum, t) => sum + t.valor, 0);
    return {
      debitsValue,
      creditsValue,
      totalUnreconciled: debitsValue + creditsValue
    };
  }, [unreconciledDebits, unreconciledCredits]);

  // Filter timeline bank data by view mode
  const timelineData = useMemo(() => {
    const filtered = searchTerm 
      ? bank.filter(t => t.descricao.toLowerCase().includes(searchTerm.toLowerCase()))
      : bank;

    const groups: Record<string, {
      label: string;
      dateObj: Date;
      entries: number;
      exits: number;
      transactions: BankTransaction[];
    }> = {};

    filtered.forEach(t => {
      const d = parseDate(t.data);
      let key = '';
      let label = '';

      if (viewMode === 'daily') {
        key = t.data;
        label = t.data;
      } else if (viewMode === 'weekly') {
        const range = getWeekRange(d);
        key = range.key;
        label = range.label;
      } else {
        key = `${d.getFullYear()}-${(d.getMonth() + 1).toString().padStart(2, '0')}`;
        label = d.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
      }

      if (!groups[key]) {
        groups[key] = { label, dateObj: d, entries: 0, exits: 0, transactions: [] };
      }

      if (t.tipo === 'Entrada') groups[key].entries += t.valor;
      else groups[key].exits += t.valor;
      groups[key].transactions.push(t);
    });

    return Object.values(groups).sort((a, b) => b.dateObj.getTime() - a.dateObj.getTime());
  }, [bank, searchTerm, viewMode]);

  const getTag = (desc: string) => {
    const d = desc.toLowerCase();
    if (d.includes('ifood')) return { label: 'iFood', icon: ShoppingBag, color: 'bg-rose-50 text-rose-600 border-rose-100' };
    if (d.includes('maquininha') || d.includes('rede') || d.includes('cielo') || d.includes('pagseguro') || d.includes('getnet')) return { label: 'Maquininha', icon: CreditCard, color: 'bg-blue-50 text-blue-600 border-blue-100' };
    if (d.includes('alimentação') || d.includes('sodexo') || d.includes('alelo') || d.includes('ticket')) return { label: 'Alimentação', icon: UtensilsCrossed, color: 'bg-emerald-50 text-emerald-600 border-emerald-100' };
    return null;
  };

  const handleDeleteBankTransaction = async (id: string, tx: BankTransaction) => {
    try {
      const bankDocRef = doc(db, `${dataPath}/bankTransactions`, id);
      await deleteDoc(bankDocRef);
      
      await logAction(
        'Exclusão',
        'Conciliação Bancária',
        `Apagou transação indesejada do extrato: "${tx.descricao}" no valor de R$ ${tx.valor.toFixed(2)}`,
        'bankTransactions',
        id,
        tx
      );
      
      showFeedback("Lançamento do extrato apagado com sucesso!");
      setDeletingTxId(null);
    } catch (err: any) {
      console.error("Erro ao apagar lançamento bancário:", err);
      showFeedback(`Erro ao apagar lançamento: ${err.message || err}`);
    }
  };

  // Reconcile single Debit transaction
  const handleReconcileDebit = async (id: string, tx: BankTransaction) => {
    try {
      const selectedMonth = debitMonths[id] || getMonthFromDateStr(tx.data) || monthOptions[0];
      const selectedCategory = debitClassifications[id] || 'Custo Variável';
      
      const currentSubcatSel = debitSubcategorySelections[id] || '';
      let selectedDetail = '';
      if (currentSubcatSel === 'OUTROS') {
        selectedDetail = debitCustomDetails[id]?.trim() || '';
      } else {
        selectedDetail = currentSubcatSel;
      }

      if (!selectedDetail) {
        showFeedback("Por favor, preencha ou selecione a subcategoria do detalhe.");
        return;
      }

      setDebitSavings(prev => ({ ...prev, [id]: true }));

      // 1. Create Financial Record
      const recordPayload = {
        mes: selectedMonth,
        valor: tx.valor,
        tipo: 'Despesa' as const,
        classificacao: selectedCategory,
        detalhes: selectedDetail.toUpperCase(),
        observacoes: `Conciliação de Extrato. Transação original: [${tx.data}] ${tx.descricao}`
      };

      const financialRef = collection(db, `${dataPath}/financialRecords`);
      const finDoc = await addDoc(financialRef, recordPayload);

      // 2. Update Bank Document
      const bankDocRef = doc(db, `${dataPath}/bankTransactions`, id);
      await updateDoc(bankDocRef, {
        reconciled: true,
        reconciledId: finDoc.id,
        reconciledMonth: selectedMonth,
        reconciledClassification: selectedCategory,
        reconciledDetails: selectedDetail.toUpperCase()
      });

      // 3. Log
      await logAction(
        'Criação', 
        'Conciliação Bancária', 
        `Conciliou débito do extrato "${tx.descricao}" para despesa "${selectedCategory} - ${selectedDetail.toUpperCase()}"`, 
        'financialRecords', 
        finDoc.id, 
        recordPayload
      );

      showFeedback("Custo conciliado com sucesso!");
      
      // Cleanup field states
      setDebitSubcategorySelections(prev => {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
      setDebitCustomDetails(prev => {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
      setDebitClassifications(prev => {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
    } catch (err: any) {
      console.error("Erro ao conciliar débito bancário:", err);
      showFeedback(`Erro ao conciliar: ${err.message || err}`);
    } finally {
      setDebitSavings(prev => ({ ...prev, [id]: false }));
    }
  };

  // Split transaction management behaviors
  const handleInitializeSplit = (txId: string, txValor: number) => {
    setSplitStates(prev => ({
      ...prev,
      [txId]: [
        { classification: 'Custo Variável', subcategorySelection: '', customDetails: '', valor: Number((txValor / 2).toFixed(2)) },
        { classification: 'Custo Variável', subcategorySelection: '', customDetails: '', valor: Number((txValor - (txValor / 2)).toFixed(2)) }
      ]
    }));
  };

  const handleAddSplitItem = (txId: string) => {
    setSplitStates(prev => {
      const list = prev[txId] || [];
      return {
        ...prev,
        [txId]: [...list, { classification: 'Custo Variável', subcategorySelection: '', customDetails: '', valor: 0 }]
      };
    });
  };

  const handleRemoveSplitItem = (txId: string, index: number) => {
    setSplitStates(prev => {
      const list = [...(prev[txId] || [])];
      list.splice(index, 1);
      return {
        ...prev,
        [txId]: list
      };
    });
  };

  const handleUpdateSplitItem = (txId: string, index: number, field: keyof SplitItem, value: any) => {
    setSplitStates(prev => {
      const list = [...(prev[txId] || [])];
      list[index] = { ...list[index], [field]: value };
      return {
        ...prev,
        [txId]: list
      };
    });
  };

  const handleCancelSplit = (txId: string) => {
    setSplitStates(prev => {
      const next = { ...prev };
      delete next[txId];
      return next;
    });
  };

  const handleReconcileSplit = async (id: string, tx: BankTransaction) => {
    const splits = splitStates[id] || [];
    if (splits.length < 1) return;

    // Calculate sum
    const totalSplit = splits.reduce((acc, current) => acc + (current.valor || 0), 0);
    // Fix floating point errors in comparison
    if (Math.abs(totalSplit - tx.valor) > 0.01) {
      showFeedback(`A soma das parcelas (R$ ${totalSplit.toFixed(2)}) deve ser exatamente igual ao total de R$ ${tx.valor.toFixed(2)}.`);
      return;
    }

    // Verify all items have subcategory
    for (let i = 0; i < splits.length; i++) {
      const item = splits[i];
      const finalDetail = item.subcategorySelection === 'OUTROS' ? item.customDetails.trim() : item.subcategorySelection;
      if (!finalDetail) {
        showFeedback(`Por favor, defina a subcategoria para o item #${i + 1}.`);
        return;
      }
      if (item.valor <= 0) {
        showFeedback(`Ao fracionar, o valor de cada item deve ser maior que zero (Item #${i + 1}).`);
        return;
      }
    }

    // Try saving
    try {
      setDebitSavings(prev => ({ ...prev, [id]: true }));
      const selectedMonth = debitMonths[id] || getMonthFromDateStr(tx.data) || monthOptions[0];

      const financialRef = collection(db, `${dataPath}/financialRecords`);

      for (let i = 0; i < splits.length; i++) {
        const item = splits[i];
        const finalDetail = (item.subcategorySelection === 'OUTROS' ? item.customDetails.trim() : item.subcategorySelection).toUpperCase();
        
        const recordPayload = {
          mes: selectedMonth,
          valor: item.valor,
          tipo: 'Despesa' as const,
          classificacao: item.classification,
          detalhes: finalDetail,
          observacoes: `Desmembramento [${i + 1}/${splits.length}] de Extrato Bancário. Transação original: [${tx.data}] ${tx.descricao} de R$ ${tx.valor.toFixed(2)}`
        };

        const finDoc = await addDoc(financialRef, recordPayload);

        // Log each split action
        await logAction(
          'Criação', 
          'Conciliação Bancária', 
          `Desmembrou parcela ${i + 1}/${splits.length} (R$ ${item.valor.toFixed(2)}) do débito "${tx.descricao}" como ${item.classification} - ${finalDetail}`, 
          'financialRecords', 
          finDoc.id, 
          recordPayload
        );
      }

      // Update Bank Document to reconciled
      const bankDocRef = doc(db, `${dataPath}/bankTransactions`, id);
      await updateDoc(bankDocRef, {
        reconciled: true,
        reconciledMonth: selectedMonth,
        reconciledClassification: 'Múltiplos (Desmembrado)',
        reconciledDetails: `${splits.length} despesas desmembrada(s)`
      });

      showFeedback("Desmembramento de custo conciliado com sucesso!");

      // Cleanup
      setSplitStates(prev => {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
      setDebitClassifications(prev => {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
      setDebitMonths(prev => {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });

    } catch (err: any) {
      console.error("Erro ao conciliar desmembramento:", err);
      showFeedback(`Erro ao conciliar desmembramento: ${err.message || err}`);
    } finally {
      setDebitSavings(prev => ({ ...prev, [id]: false }));
    }
  };

  // Grouped confirmation/reconciliation of credit entries (revenues)
  const handleGroupReconcileCredits = async () => {
    const selectedIds = Object.keys(selectedCreditIds).filter(id => selectedCreditIds[id] === true);
    if (selectedIds.length === 0) {
      setCreditGroupMessage("Selecione ao menos um crédito do extrato.");
      return;
    }

    let finalCreditDetail = '';
    if (creditGroupSubcategorySel === 'OUTROS') {
      finalCreditDetail = creditGroupCustomDetails.trim();
    } else {
      finalCreditDetail = creditGroupSubcategorySel;
    }

    if (!finalCreditDetail) {
      setCreditGroupMessage("Preencha a subcategoria de faturamento / detalhes do grupo.");
      return;
    }

    try {
      setIsSavingCreditGroup(true);
      setCreditGroupMessage("Processando conciliação agrupada...");

      const selectedTxs = unreconciledCredits.filter(t => t.id && selectedIds.includes(t.id));
      const totalAmount = selectedTxs.reduce((sum, t) => sum + t.valor, 0);
      const formattedMonth = creditGroupMonth || monthOptions[0];
      const detailUpper = finalCreditDetail.toUpperCase();

      const descriptorsList = selectedTxs.map(t => `[${t.data}]: ${t.descricao}`).join(' | ');

      // 1. Create a single combined FinancialRecord representing this group's revenue
      const recordPayload = {
        mes: formattedMonth,
        valor: totalAmount,
        tipo: 'Receita' as const,
        classificacao: 'Receita', // Classificação standard para créditos
        detalhes: detailUpper,
        observacoes: `Grupo conciliado do extrato bancário. Inclui: ${descriptorsList}`
      };

      const financialRef = collection(db, `${dataPath}/financialRecords`);
      const finDoc = await addDoc(financialRef, recordPayload);

      // 2. Mark all reconciled transactions in Firestore
      for (const tx of selectedTxs) {
        if (!tx.id) continue;
        const bankDocRef = doc(db, `${dataPath}/bankTransactions`, tx.id);
        await updateDoc(bankDocRef, {
          reconciled: true,
          reconciledId: finDoc.id,
          reconciledMonth: formattedMonth,
          reconciledClassification: 'Receita',
          reconciledDetails: detailUpper
        });
      }

      // 3. Log action
      await logAction(
        'Criação', 
        'Conciliação Bancária', 
        `Conciliou grupo de ${selectedTxs.length} entries de crédito (Total: R$ ${totalAmount.toFixed(2)}) como Receita "${detailUpper}" no mês ${formattedMonth}`, 
        'financialRecords', 
        finDoc.id, 
        recordPayload
      );

      // Reset selection and message
      setSelectedCreditIds({});
      setCreditGroupSubcategorySel('');
      setCreditGroupCustomDetails('');
      setCreditGroupMessage("Faturamento agrupado e conciliado com sucesso!");
      setTimeout(() => setCreditGroupMessage(null), 3000);
    } catch (err: any) {
      console.error("Erro ao conciliar créditos bancários:", err);
      setCreditGroupMessage(`Erro na operação: ${err.message || err}`);
    } finally {
      setIsSavingCreditGroup(false);
    }
  };

  // Undo/Revert previous reconciliation
  const handleUndoReconciliation = async (tx: BankTransaction) => {
    if (!tx.id) return;
    try {
      showFeedback("Desfazendo conciliação...");

      // If reconciled individually or in a group, we might find multiple transactions sharing the same financial record
      if (tx.reconciledId) {
        try {
          // Remove from financialRecords collection in Firestore
          const finDocRef = doc(db, `${dataPath}/financialRecords`, tx.reconciledId);
          await deleteDoc(finDocRef);
        } catch (e) {
          console.log("Associated financial record not found or already deleted.", e);
        }

        // Find and unlock ALL bank transactions pointing to that financial record ID
        const q = query(collection(db, `${dataPath}/bankTransactions`), where('reconciledId', '==', tx.reconciledId));
        const snap = await getDocs(q);
        
        for (const docSnap of snap.docs) {
          await updateDoc(docSnap.ref, {
            reconciled: false,
            reconciledId: null,
            reconciledMonth: null,
            reconciledClassification: null,
            reconciledDetails: null
          });
        }
      } else {
        // Just revert this single transaction if no reconciledId
        const bankDocRef = doc(db, `${dataPath}/bankTransactions`, tx.id);
        await updateDoc(bankDocRef, {
          reconciled: false,
          reconciledId: null,
          reconciledMonth: null,
          reconciledClassification: null,
          reconciledDetails: null
        });
      }

      await logAction('Exclusão', 'Conciliação Bancária', `Desfez conciliação da transação do extrato "${tx.descricao}"`, 'bankTransactions', tx.id, null);
      showFeedback("Lançamento revertido com sucesso! O item voltou à lista de pendentes.");
    } catch (err: any) {
      console.error("Erro ao desfazer conciliação:", err);
      showFeedback(`Erro ao desfazer: ${err.message || err}`);
    }
  };

  const showFeedback = (msg: string) => {
    setActionFeedback(msg);
    setTimeout(() => setActionFeedback(null), 4000);
  };

  // Helper toggle all credits selection
  const handleToggleAllCredits = (checked: boolean) => {
    const ids: Record<string, boolean> = {};
    if (checked) {
      unreconciledCredits.forEach(t => {
        if (t.id) ids[t.id] = true;
      });
    }
    setSelectedCreditIds(ids);
  };

  const areAllCreditsSelected = useMemo(() => {
    if (unreconciledCredits.length === 0) return false;
    return unreconciledCredits.every(t => t.id && selectedCreditIds[t.id] === true);
  }, [unreconciledCredits, selectedCreditIds]);

  const selectedCreditsCount = useMemo(() => {
    return Object.values(selectedCreditIds).filter(v => v === true).length;
  }, [selectedCreditIds]);

  const selectedCreditsTotal = useMemo(() => {
    return unreconciledCredits
      .filter(t => t.id && selectedCreditIds[t.id] === true)
      .reduce((sum, t) => sum + t.valor, 0);
  }, [unreconciledCredits, selectedCreditIds]);

  return (
    <div className="space-y-8 pb-12">
      {/* Dynamic Feedback Alert */}
      {actionFeedback && (
        <div className="fixed top-20 right-6 z-50 bg-slate-900 border border-slate-800 text-white px-5 py-3.5 rounded-2xl shadow-xl flex items-center gap-3 text-xs font-bold animate-pulse">
          <Activity className="w-4 h-4 text-emerald-400 rotate-12" />
          <span>{actionFeedback}</span>
        </div>
      )}

      {/* Main Title & Main Tab Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div>
          <h3 className="text-xl font-black text-slate-900 tracking-tight">Extrato & Fluxo Financeiro</h3>
          <p className="text-sm text-slate-500 font-medium">Instale dados bancários reais e cruze custos e faturamentos.</p>
        </div>

        {/* Global Navigation Tabs */}
        <div className="bg-slate-100 p-1.5 rounded-2xl flex items-center gap-1 self-start lg:self-center shadow-sm flex-wrap">
          <button
            onClick={() => setActiveTab('analysis')}
            className={cn(
              "px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-2",
              activeTab === 'analysis' 
                ? "bg-white text-blue-600 shadow-md transform scale-102"
                : "text-slate-500 hover:text-slate-950"
            )}
          >
            <CalendarRange className="w-4 h-4" />
            <span>Fluxo de Caixa</span>
          </button>
          <button
            onClick={() => setActiveTab('multilevel' as any)}
            className={cn(
              "px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-2",
              activeTab === ('multilevel' as any) 
                ? "bg-white text-blue-600 shadow-md transform scale-102"
                : "text-slate-500 hover:text-slate-950"
            )}
          >
            <Layers className="w-4 h-4 text-indigo-500" />
            <span>Análise Multinível (4 Níveis)</span>
          </button>
          <button
            onClick={() => setActiveTab('revenue')}
            className={cn(
              "px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-2",
              activeTab === 'revenue' 
                ? "bg-white text-emerald-600 shadow-md transform scale-102"
                : "text-slate-500 hover:text-slate-950"
            )}
          >
            <CreditCard className="w-4 h-4 text-emerald-500" />
            <span>Faturamento & Vouchers</span>
          </button>
        </div>
      </div>

      {activeTab === 'revenue' && (
        <RevenueAnalysis financial={filteredFinancialRecords} bank={filteredBank} sales={sales} selectedMonths={selectedMonths} userId={dataPath} />
      )}

      {activeTab === ('multilevel' as any) && (
        <MultiLevelAnalysis financial={filteredFinancialRecords} />
      )}

      {/* Content for TAB 1: VISÃO DE FLUXO DE CAIXA (CHRONOLOGY/TIMELINE) */}
      {activeTab === 'analysis' && (
        <div className="space-y-6">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-6 bg-slate-50/50 p-4 rounded-3xl border border-slate-100">
            <div className="flex items-center gap-3">
              <span className="bg-emerald-100 text-emerald-800 text-[10px] font-black uppercase px-2.5 py-1 rounded-md tracking-wider">
                Consolidado Real
              </span>
              <p className="text-xs font-black text-slate-400 uppercase tracking-widest">
                Lançamentos importados do extrato
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <div className="bg-slate-200/50 p-0.5 rounded-xl flex items-center gap-1">
                {(['daily', 'weekly', 'monthly'] as ViewMode[]).map((mode) => (
                  <button
                    key={mode}
                    onClick={() => setViewMode(mode)}
                    className={cn(
                      "px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all",
                      viewMode === mode 
                        ? "bg-white text-slate-800 shadow-sm" 
                        : "text-slate-500 hover:text-slate-900"
                    )}
                  >
                    {mode === 'daily' ? 'Diário' : mode === 'weekly' ? 'Semanal' : 'Mensal'}
                  </button>
                ))}
              </div>

              <div className="relative min-w-[240px]">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input 
                  type="text" 
                  placeholder="Buscar lançamento..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full pl-10 pr-4 py-2 bg-white border border-slate-200/70 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 transition-all font-bold uppercase tracking-wider"
                />
              </div>
            </div>
          </div>

          {/* Core Bank Accounts summary */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <motion.div 
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="bg-emerald-50/50 p-6 rounded-3xl border border-emerald-100/60 shadow-sm relative overflow-hidden"
            >
              <ArrowUpCircle className="absolute -right-4 -bottom-4 w-24 h-24 text-emerald-200/30 rotate-12" />
              <p className="text-xs font-black text-emerald-600 uppercase tracking-widest mb-1.5">Entradas Totais (Histórico)</p>
              <h3 className="text-2xl font-black text-emerald-700 tabular-nums">{formatCurrency(stats.entries)}</h3>
            </motion.div>

            <motion.div 
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 }}
              className="bg-rose-50/50 p-6 rounded-3xl border border-rose-100/60 shadow-sm relative overflow-hidden"
            >
              <ArrowDownCircle className="absolute -right-4 -bottom-4 w-24 h-24 text-rose-200/30 -rotate-12" />
              <p className="text-xs font-black text-rose-600 uppercase tracking-widest mb-1.5">Saídas Totais (Histórico)</p>
              <h3 className="text-2xl font-black text-rose-700 tabular-nums">{formatCurrency(stats.exits)}</h3>
            </motion.div>

            <motion.div 
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2 }}
              className="bg-blue-50/50 p-6 rounded-3xl border border-blue-100/60 shadow-sm relative overflow-hidden"
            >
              <p className="text-xs font-black text-blue-600 uppercase tracking-widest mb-1.5">Saldo Bancário (Sobra)</p>
              <h3 className="text-2xl font-black text-blue-700 tabular-nums">{formatCurrency(stats.balance)}</h3>
            </motion.div>
          </div>

          {/* Timeline Dates Accordion */}
          <div className="space-y-4">
            {timelineData.length > 0 ? (
              timelineData.map((group, groupIdx) => (
                <motion.div 
                  key={group.label}
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: groupIdx * 0.05 }}
                  className="bg-white rounded-3xl border border-slate-100 shadow-sm overflow-hidden"
                >
                  <button 
                    onClick={() => toggleDate(group.label)}
                    className="w-full px-6 py-5 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50/50 transition-colors text-left"
                  >
                    <div className="flex items-center gap-4">
                      <div className="w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center text-slate-500">
                        <Calendar className="w-6 h-6" />
                      </div>
                      <div>
                        <h4 className="text-sm font-black text-slate-900 uppercase tracking-wider">
                          {group.label}
                        </h4>
                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mt-0.5">
                          {group.transactions.length} lançamentos
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-8">
                      <div className="hidden md:block text-right">
                        <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Resumo Período</p>
                        <div className="flex items-center gap-3 text-[11px] font-black mt-1">
                          <span className="text-emerald-600">+{formatCurrency(group.entries)}</span>
                          <span className="text-rose-600">-{formatCurrency(group.exits)}</span>
                        </div>
                      </div>

                      <div className="text-right px-4.5 py-2.5 bg-slate-50/80 rounded-2xl min-w-[150px]">
                        <p className="text-[8px] font-black text-slate-400 uppercase tracking-widest leading-none">Resultado</p>
                        <p className={cn(
                          "text-xs font-black tabular-nums mt-1",
                          group.entries - group.exits >= 0 ? "text-emerald-600" : "text-rose-600"
                        )}>
                          {formatCurrency(group.entries - group.exits)}
                        </p>
                      </div>
                      
                      {expandedDates[group.label] ? <ChevronUp className="w-5 h-5 text-slate-300" /> : <ChevronDown className="w-5 h-5 text-slate-300" />}
                    </div>
                  </button>

                  <AnimatePresence>
                    {expandedDates[group.label] && (
                      <motion.div 
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        className="overflow-hidden border-t border-slate-50 bg-slate-50/20"
                      >
                        <div className="px-6 py-4 space-y-2">
                          {group.transactions.map((t, tIdx) => {
                            const tag = getTag(t.descricao);
                            return (
                              <div key={tIdx} className="bg-white p-4.5 rounded-2xl border border-slate-100 shadow-sm flex items-center justify-between gap-4 group hover:border-slate-200/80 transition-all">
                                <div className="flex items-center gap-4">
                                  <div className={cn(
                                    "w-10 h-10 rounded-xl flex items-center justify-center",
                                    t.tipo === 'Entrada' ? "bg-emerald-50 text-emerald-600" : "bg-rose-50 text-rose-600"
                                  )}>
                                    {t.tipo === 'Entrada' ? <ArrowUpCircle className="w-5 h-5" /> : <ArrowDownCircle className="w-5 h-5" />}
                                  </div>
                                  <div>
                                    <h5 className="text-xs font-black text-slate-900 uppercase tracking-wide truncate max-w-[200px] md:max-w-md">
                                      {t.descricao}
                                    </h5>
                                    <div className="flex flex-wrap items-center gap-2 mt-1.5">
                                      <span className="text-[9px] font-bold text-slate-400">{t.data}</span>
                                      {(t.reconciled || isAutoReconciled(t.data)) && (
                                        <span className="bg-blue-50 text-blue-600 border border-blue-100 text-[8px] font-black uppercase px-1.5 py-0.5 rounded">
                                          CONCILIADO {t.reconciledMonth ? `EM ${t.reconciledMonth}` : '(LANÇADO)'} • {t.reconciledDetails || 'CONSOLIDADO ANTERIOR'}
                                        </span>
                                      )}
                                      {tag && (
                                        <span className={cn("px-2 py-0.5 rounded text-[8px] font-black border", tag.color)}>
                                          {tag.label.toUpperCase()}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>
                                <div className={cn(
                                  "text-xs font-black tabular-nums",
                                  t.tipo === 'Entrada' ? "text-emerald-600" : "text-rose-600"
                                )}>
                                  {t.tipo === 'Entrada' ? '+' : '-'}{formatCurrency(t.valor)}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.div>
              ))
            ) : (
              <div className="bg-white border-2 border-dashed border-slate-100 rounded-3xl py-20 text-center">
                <Clock className="w-12 h-12 text-slate-200 mx-auto mb-4" />
                <p className="text-xs font-black uppercase tracking-widest text-slate-400 italic">Nenhum registro para o período.</p>
              </div>
            )}
          </div>
        </div>
      )}


    </div>
  );
};