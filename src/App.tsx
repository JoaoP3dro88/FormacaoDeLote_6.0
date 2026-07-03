import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import "./App.css";
import { useEffect, useRef, useState, useMemo } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { toast, ToastContainer } from "react-toastify";
import ColumnFilter from "./components/ColumnFilter";
import { NumericFilter, NumericFilterState } from "./components/NumericFilter";

type FormacaoItem = {
  part_number: number;
  qtd: number;
  loteminimo: number | null;
  loteminimo_original: number | null;
};

type OcorrenciaItem = {
  part_number: number,
  saporder_number: number,
  data: string
}

type ComparacaoItem = {
  part_number: number;
  qtd: number;
  loteminimo: number;
  status: boolean;
};

type PrioridadeItem = {
  tool: string;
  prioridade: string;
  index_prioridade: string;
  lote_recalculado: boolean;
  minimum_turnover: string;
  current_turnover: string;
};

type FerramentasEmAfiacaoItem = {
  part_number: number;
  qtd: number;
  tipo: string;
  qtd_ordens: number;
  data_abertura_mais_antiga: string;
};

type FerramentasRunners = {
  part_number: number;
  runner: string;
}

// Tipos para o sistema de filtros
type FiltrosState = {
  texto: string;
  prioridade: string;
  tipoAfiacao: string;
  formouLote: string; // "todos", "sim", "nao"
};

function formatarData(data: string) {
  const d = new Date(data);
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function formatarDataSimples(data: string) {
  const d = new Date(data);
  return d.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  });
}

// Função para aplicar filtros cruzados - VERSÃO COM MÚLTIPLOS FILTROS
const aplicarFiltrosCruzados = (
  formacao: FormacaoItem[],
  ferramentasAfiacao: FerramentasEmAfiacaoItem[],
  ocorrencias: OcorrenciaItem[],
  prioridades: PrioridadeItem[],
  filtros: FiltrosState
) => {
  const { texto, prioridade, tipoAfiacao, formouLote } = filtros;
  
  let formacaoFinal: FormacaoItem[] = formacao || [];
  let afiacaoFinal: FerramentasEmAfiacaoItem[] = ferramentasAfiacao || [];
  
  // 1. APLICAR FILTRO DE TEXTO (se existir)
  if (texto.trim()) {
    formacaoFinal = formacaoFinal.filter(item =>
      item.part_number.toString().toLowerCase().includes(texto.trim().toLowerCase())
    );
    
    afiacaoFinal = afiacaoFinal.filter(item =>
      item.part_number.toString().toLowerCase().includes(texto.trim().toLowerCase())
    );
  }
  
  // 2. APLICAR FILTRO DE PRIORIDADE (se existir)
  if (prioridade.trim()) {
    formacaoFinal = formacaoFinal.filter(item => {
      const prioridadeItem = prioridades?.find(
        p => p.tool === item.part_number.toString()
      )?.prioridade?.toLowerCase() || "";
      return prioridadeItem === prioridade.trim().toLowerCase();
    });
    
    // Filtrar afiação baseado nas ferramentas restantes na formação
    const partNumbersFormacao = new Set(formacaoFinal.map(f => f.part_number));
    afiacaoFinal = afiacaoFinal.filter(item =>
      partNumbersFormacao.has(item.part_number)
    );
  }
  
  // 3. APLICAR FILTRO "FORMOU LOTE?" (se não for "todos")
  if (formouLote !== 'todos') {
    formacaoFinal = formacaoFinal.filter(item => {
      const formou = item.loteminimo !== null && item.qtd >= item.loteminimo;
      return formouLote === 'sim' ? formou : !formou;
    });
    
    // Filtrar afiação baseado nas ferramentas restantes na formação
    const partNumbersFormacao = new Set(formacaoFinal.map(f => f.part_number));
    afiacaoFinal = afiacaoFinal.filter(item =>
      partNumbersFormacao.has(item.part_number)
    );
  }
  
  // 4. APLICAR FILTRO DE TIPO DE AFIAÇÃO (se existir)
  if (tipoAfiacao.trim()) {
    afiacaoFinal = afiacaoFinal.filter(item =>
      item.tipo?.toLowerCase().includes(tipoAfiacao.trim().toLowerCase())
    );
    
    // Filtrar formação baseado nas ferramentas restantes na afiação
    const partNumbersAfiacao = new Set(afiacaoFinal.map(f => f.part_number));
    formacaoFinal = formacaoFinal.filter(item =>
      partNumbersAfiacao.has(item.part_number)
    );
  }
  
  // 5. ORDENAÇÃO DA FORMAÇÃO - SEM FILTROS, ORDENA POR PRIORIDADE E ÍNDICE
  formacaoFinal = formacaoFinal.sort((a, b) => {
    // Busca os itens de prioridade
    const itemA = (prioridades && Array.isArray(prioridades)) 
      ? prioridades.find(p => p.tool.toString() === a.part_number.toString())
      : null;
    
    const itemB = (prioridades && Array.isArray(prioridades)) 
      ? prioridades.find(p => p.tool.toString() === b.part_number.toString())
      : null;
    
    // Se não tem dados de prioridade, mantém ordem original
    if (!itemA && !itemB) return 0;
    if (!itemA) return 1;  // A vai para o final
    if (!itemB) return -1; // B vai para o final
    
    const prioridadeA = itemA.prioridade?.trim().toUpperCase() || "";
    const prioridadeB = itemB.prioridade?.trim().toUpperCase() || "";
    const indexA = itemA.index_prioridade;
    const indexB = itemB.index_prioridade;
    
    // Função para extrair número da prioridade
    const getPrioridadeNumero = (prioridade: string) => {
      if (!prioridade) return 9999;
      
      // Mapeamento das prioridades conhecidas
      const prioridadeMap: { [key: string]: number } = {
        "P0": 0, "P1": 1, "P2": 2, "P3": 3, "P4": 4, "P5": 5,
        "P400": 400, "P401": 401, "P402": 402, "P403": 403, "P404": 404
      };
      
      if (prioridadeMap[prioridade] !== undefined) {
        return prioridadeMap[prioridade];
      }
      
      // Tenta extrair número de padrões como "P123"
      const match = prioridade.match(/^P(\d+)$/);
      if (match) {
        const num = parseInt(match[1], 10);
        return isNaN(num) ? 9999 : num;
      }
      
      return 9999;
    };
    
    // Função para processar índice
    const getIndexNumero = (index: string | null | undefined) => {
      if (!index || index === "-" || index.trim() === '') return 999999;
      const numero = parseFloat(index.toString());
      return isNaN(numero) ? 999999 : numero;
    };
    
    // Calcula os números de prioridade
    const numeroA = getPrioridadeNumero(prioridadeA);
    const numeroB = getPrioridadeNumero(prioridadeB);
    
    // 1º critério: prioridade (P0=0, P1=1, etc.)
    if (numeroA !== numeroB) {
      return numeroA - numeroB;
    }
    
    // 2º critério: índice dentro da mesma prioridade
    const indexNumeroA = getIndexNumero(indexA);
    const indexNumeroB = getIndexNumero(indexB);
    
    if (indexNumeroA !== indexNumeroB) {
      return indexNumeroA - indexNumeroB;
    }
    
    // 3º critério: part_number como desempate final
    return a.part_number.toString().localeCompare(b.part_number.toString(), undefined, { numeric: true });
  });
  
  // 6. FILTRAR OCORRÊNCIAS
  const ocorrenciasOrdenadas = [...(ocorrencias || [])].sort((a, b) =>
    new Date(b.data).getTime() - new Date(a.data).getTime()
  );
  
  let ocorrenciasFiltradas = ocorrenciasOrdenadas;
  
  // Se há qualquer filtro ativo, filtrar ocorrências baseado na formação final
  if (texto.trim() || prioridade.trim() || tipoAfiacao.trim() || formouLote !== 'todos') {
    const partNumbersFormacaoFinal = new Set(formacaoFinal.map(f => f.part_number));
    ocorrenciasFiltradas = ocorrenciasOrdenadas.filter(item =>
      partNumbersFormacaoFinal.has(item.part_number)
    );
  }
  
  return {
    formacao: formacaoFinal,
    afiacao: afiacaoFinal,
    ocorrencias: ocorrenciasFiltradas,
    stats: {
      totalFormacao: formacao?.length || 0,
      totalAfiacao: ferramentasAfiacao?.length || 0,
      filtradoFormacao: formacaoFinal.length,
      filtradoAfiacao: afiacaoFinal.length,
      filtradoOcorrencias: ocorrenciasFiltradas.length
    }
  };
};

function App() {
  const [formacao, setFormacao] = useState<FormacaoItem[]>([]);
  const [ocorrencias, setOcorrencias] = useState<OcorrenciaItem[]>([]);
  const [comparacoes, setComparacoes] = useState<ComparacaoItem[]>([]);
  const [prioridades, setPrioridades] = useState<PrioridadeItem[]>([]);
  const [ferramentasAfiacao, setFerramentasAfiacao] = useState<FerramentasEmAfiacaoItem[]>([]);
  const [calculandoPrioridades, setCalculandoPrioridades] = useState(false);
  const [ultimaAtualizacaoPrioridades, setUltimaAtualizacaoPrioridades] = useState<string | null>(null);
  const [runners, setRunners] = useState<FerramentasRunners[]>([]);
  
  // Estado dos filtros
  const [filtros, setFiltros] = useState<FiltrosState>({
    texto: '',
    prioridade: '',
    tipoAfiacao: '',
    formouLote: 'todos'
  });

  // Estado da sidebar
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Filtros de coluna para tabelas principais
  const [filtroFormacaoFerramenta, setFiltroFormacaoFerramenta] = useState<Set<string>>(new Set());
  const [filtroFormacaoQtd, setFiltroFormacaoQtd] = useState<Set<string>>(new Set());
  const [filtroFormacaoLoteMin, setFiltroFormacaoLoteMin] = useState<Set<string>>(new Set());
  const [filtroFormacaoPrioridade, setFiltroFormacaoPrioridade] = useState<Set<string>>(new Set());
  const [filtroFormacaoGiro, setFiltroFormacaoGiro] = useState<NumericFilterState>({
    mode: 'all',
    specificValues: new Set(),
    comparisonValue: null
  });

  const [filtroOcorrenciaFerramenta, setFiltroOcorrenciaFerramenta] = useState<Set<string>>(new Set());
  const [filtroOcorrenciaOrdem, setFiltroOcorrenciaOrdem] = useState<Set<string>>(new Set());
  const [filtroOcorrenciaData, setFiltroOcorrenciaData] = useState<Set<string>>(new Set());

  const [filtroAfiacaoFerramenta, setFiltroAfiacaoFerramenta] = useState<Set<string>>(new Set());
  const [filtroAfiacaoQtd, setFiltroAfiacaoQtd] = useState<Set<string>>(new Set());
  const [filtroAfiacaoTipo, setFiltroAfiacaoTipo] = useState<Set<string>>(new Set());
  const [filtroAfiacaoOrdens, setFiltroAfiacaoOrdens] = useState<Set<string>>(new Set());
  const [filtroAfiacaoData, setFiltroAfiacaoData] = useState<Set<string>>(new Set());

  // Estados de ordenação
  const [sortColumn, setSortColumn] = useState<string | null>(null);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc' | null>(null);

  // Aplicar filtros usando useMemo para otimização
  const dadosFiltrados = useMemo(() => 
    aplicarFiltrosCruzados(formacao, ferramentasAfiacao, ocorrencias, prioridades, filtros),
    [formacao, ferramentasAfiacao, ocorrencias, prioridades, filtros]
  );

  // Aplicar filtros adicionais de coluna
  const dadosComFiltrosDeColuna = useMemo(() => {
    let formacaoFinal = [...dadosFiltrados.formacao];
    let ocorrenciasFinal = [...dadosFiltrados.ocorrencias];
    let afiacaoFinal = [...dadosFiltrados.afiacao];

    // Filtros da tabela de Formação
    if (filtroFormacaoFerramenta.size > 0) {
      formacaoFinal = formacaoFinal.filter(item =>
        filtroFormacaoFerramenta.has(item.part_number.toString())
      );
    }
    if (filtroFormacaoQtd.size > 0) {
      formacaoFinal = formacaoFinal.filter(item =>
        filtroFormacaoQtd.has(item.qtd.toString())
      );
    }
    if (filtroFormacaoLoteMin.size > 0) {
      formacaoFinal = formacaoFinal.filter(item =>
        filtroFormacaoLoteMin.has((item.loteminimo ?? "⚪").toString())
      );
    }
    if (filtroFormacaoPrioridade.size > 0) {
      formacaoFinal = formacaoFinal.filter(item => {
        const prioridadeItem = prioridades?.find(
          p => p.tool === item.part_number.toString()
        )?.prioridade || "N/A";
        return filtroFormacaoPrioridade.has(prioridadeItem);
      });
    }
    
    // Filtro numérico de Giro Atual
    if (filtroFormacaoGiro.mode !== 'all') {
      formacaoFinal = formacaoFinal.filter(item => {
        const prioridadeItem = prioridades?.find(
          p => p.tool === item.part_number.toString()
        );
        
        if (!prioridadeItem) return false;
        
        const giroAtual = parseFloat(prioridadeItem.current_turnover);
        if (isNaN(giroAtual)) return false;
        
        if (filtroFormacaoGiro.mode === 'greater' && filtroFormacaoGiro.comparisonValue !== null) {
          const resultado = giroAtual > filtroFormacaoGiro.comparisonValue;
          return resultado;
        }
        
        if (filtroFormacaoGiro.mode === 'less' && filtroFormacaoGiro.comparisonValue !== null) {
          const resultado = giroAtual < filtroFormacaoGiro.comparisonValue;
          return resultado;
        }
        
        if (filtroFormacaoGiro.mode === 'specific') {
          return filtroFormacaoGiro.specificValues.has(giroAtual);
        }
        
        return false; // Se nenhum modo aplicável, não mostrar
      });
    }

    // Filtros da tabela de Ocorrências
    if (filtroOcorrenciaFerramenta.size > 0) {
      ocorrenciasFinal = ocorrenciasFinal.filter(item =>
        filtroOcorrenciaFerramenta.has(item.part_number.toString())
      );
    }
    if (filtroOcorrenciaOrdem.size > 0) {
      ocorrenciasFinal = ocorrenciasFinal.filter(item =>
        filtroOcorrenciaOrdem.has(item.saporder_number.toString())
      );
    }
    if (filtroOcorrenciaData.size > 0) {
      ocorrenciasFinal = ocorrenciasFinal.filter(item =>
        filtroOcorrenciaData.has(formatarData(item.data))
      );
    }

    // Filtros da tabela de Afiação
    if (filtroAfiacaoFerramenta.size > 0) {
      afiacaoFinal = afiacaoFinal.filter(item =>
        filtroAfiacaoFerramenta.has(item.part_number.toString())
      );
    }
    if (filtroAfiacaoQtd.size > 0) {
      afiacaoFinal = afiacaoFinal.filter(item =>
        filtroAfiacaoQtd.has(item.qtd.toString())
      );
    }
    if (filtroAfiacaoTipo.size > 0) {
      afiacaoFinal = afiacaoFinal.filter(item =>
        filtroAfiacaoTipo.has(item.tipo)
      );
    }
    if (filtroAfiacaoOrdens.size > 0) {
      afiacaoFinal = afiacaoFinal.filter(item =>
        filtroAfiacaoOrdens.has(item.qtd_ordens.toString())
      );
    }
    if (filtroAfiacaoData.size > 0) {
      afiacaoFinal = afiacaoFinal.filter(item =>
        filtroAfiacaoData.has(formatarData(item.data_abertura_mais_antiga))
      );
    }

    return {
      formacao: formacaoFinal,
      ocorrencias: ocorrenciasFinal,
      afiacao: afiacaoFinal,
      stats: dadosFiltrados.stats
    };
  }, [
    dadosFiltrados,
    prioridades,
    filtroFormacaoFerramenta,
    filtroFormacaoQtd,
    filtroFormacaoLoteMin,
    filtroFormacaoPrioridade,
    filtroFormacaoGiro,
    filtroOcorrenciaFerramenta,
    filtroOcorrenciaOrdem,
    filtroOcorrenciaData,
    filtroAfiacaoFerramenta,
    filtroAfiacaoQtd,
    filtroAfiacaoTipo,
    filtroAfiacaoOrdens,
    filtroAfiacaoData
  ]);

  // Aplicar ordenação personalizada
  const dadosOrdenados = useMemo(() => {
    if (!sortColumn || !sortDirection) {
      return dadosComFiltrosDeColuna;
    }

    const sortData = <T extends any>(data: T[], getValueFn: (item: T) => any): T[] => {
      return [...data].sort((a, b) => {
        const valueA = getValueFn(a);
        const valueB = getValueFn(b);

        // Tentar conversão numérica
        const numA = parseFloat(valueA);
        const numB = parseFloat(valueB);

        if (!isNaN(numA) && !isNaN(numB)) {
          return sortDirection === 'asc' ? numA - numB : numB - numA;
        }

        // Ordenação de string
        const strA = String(valueA).toLowerCase();
        const strB = String(valueB).toLowerCase();

        if (strA < strB) return sortDirection === 'asc' ? -1 : 1;
        if (strA > strB) return sortDirection === 'asc' ? 1 : -1;
        return 0;
      });
    };

    let formacaoOrdenada = dadosComFiltrosDeColuna.formacao;
    let ocorrenciasOrdenadas = dadosComFiltrosDeColuna.ocorrencias;
    let afiacaoOrdenada = dadosComFiltrosDeColuna.afiacao;

    // Ordenar tabela de Formação
    if (sortColumn.startsWith('formacao-')) {
      const col = sortColumn.replace('formacao-', '');
      if (col === 'ferramenta') {
        formacaoOrdenada = sortData(formacaoOrdenada, item => item.part_number);
      } else if (col === 'qtd') {
        formacaoOrdenada = sortData(formacaoOrdenada, item => item.qtd);
      } else if (col === 'lotemin') {
        formacaoOrdenada = sortData(formacaoOrdenada, item => item.loteminimo ?? 0);
      } else if (col === 'prioridade') {
        formacaoOrdenada = sortData(formacaoOrdenada, item => {
          const prioridadeItem = prioridades?.find(p => p.tool === item.part_number.toString());
          return prioridadeItem?.prioridade || "ZZZ";
        });
      } else if (col === 'giro') {
        formacaoOrdenada = sortData(formacaoOrdenada, item => {
          const prioridadeItem = prioridades?.find(p => p.tool === item.part_number.toString());
          return prioridadeItem ? parseFloat(prioridadeItem.current_turnover) : 0;
        });
      }
    }

    // Ordenar tabela de Ocorrências
    if (sortColumn.startsWith('ocorrencia-')) {
      const col = sortColumn.replace('ocorrencia-', '');
      if (col === 'ferramenta') {
        ocorrenciasOrdenadas = sortData(ocorrenciasOrdenadas, item => item.part_number);
      } else if (col === 'ordem') {
        ocorrenciasOrdenadas = sortData(ocorrenciasOrdenadas, item => item.saporder_number);
      } else if (col === 'data') {
        ocorrenciasOrdenadas = sortData(ocorrenciasOrdenadas, item => new Date(item.data).getTime());
      }
    }

    // Ordenar tabela de Afiação
    if (sortColumn.startsWith('afiacao-')) {
      const col = sortColumn.replace('afiacao-', '');
      if (col === 'ferramenta') {
        afiacaoOrdenada = sortData(afiacaoOrdenada, item => item.part_number);
      } else if (col === 'qtd') {
        afiacaoOrdenada = sortData(afiacaoOrdenada, item => item.qtd);
      } else if (col === 'tipo') {
        afiacaoOrdenada = sortData(afiacaoOrdenada, item => item.tipo);
      } else if (col === 'ordens') {
        afiacaoOrdenada = sortData(afiacaoOrdenada, item => item.qtd_ordens);
      } else if (col === 'data') {
        afiacaoOrdenada = sortData(afiacaoOrdenada, item => new Date(item.data_abertura_mais_antiga).getTime());
      }
    }

    return {
      formacao: formacaoOrdenada,
      ocorrencias: ocorrenciasOrdenadas,
      afiacao: afiacaoOrdenada,
      stats: dadosComFiltrosDeColuna.stats
    };
  }, [dadosComFiltrosDeColuna, sortColumn, sortDirection, prioridades]);

  // Função para manipular ordenação
  const handleSort = (column: string) => (direction: 'asc' | 'desc' | null) => {
    if (direction === null) {
      setSortColumn(null);
      setSortDirection(null);
    } else {
      setSortColumn(column);
      setSortDirection(direction);
    }
  };

  // Função para limpar todos os filtros
  const limparFiltros = () => {
    setFiltros({
      texto: '',
      prioridade: '',
      tipoAfiacao: '',
      formouLote: 'todos'
    });
  };

  const prioridadesUnicas = useMemo(() => {
    return ['P0', 'P1', 'P2', 'P3', 'P4', 'P5'];
  }, []);

  const tiposAfiacaoUnicos = useMemo(() => {
    const tipos_set = new Set(
      ferramentasAfiacao.map(f => f.tipo).filter(t => t && t.trim() !== '')
    );
    return Array.from(tipos_set).sort();
  }, [ferramentasAfiacao]);

  // Suas funções existentes...
  async function fetchOcorerncias() {
    try {
      const data = await invoke<OcorrenciaItem[]>("get_ocorrencias");
      setOcorrencias(data);
    } catch (err) {
      console.error("❌ Erro ao buscar dados de Ocorrencias:", err);
    }
  }

  async function fetchFormacao() {
    try {
      const data = await invoke<FormacaoItem[]>("get_formacao");
      setFormacao(data);
    } catch (err) {
      console.error("❌ Erro ao buscar dados de Formacao:", err);
    }
  }

  async function fetchComparacao() {
    try {
      const data = await invoke<ComparacaoItem[]>("get_comparacao_lotes");
      setComparacoes(data);
    } catch (err) {
      console.error("❌ Erro ao buscar dados de comparação:", err);
    }
  }
  
  async function refresh() {
    await SQLQuerry();
    await fetchFormacao();
    await fetchOcorerncias();
    await fetchComparacao();
    await fetchFerramentasAfiacao();

    await buscarHorarioDoBackend();

    toast.dismiss();
    toast.info("🛠️ Atualização manual realizada", { toastId: "atualizacao" });
    // console.clear()
    const agora = new Date().toLocaleString();
    console.log(`🛠️ [${agora}] Executando atualização manual SQL...`);
  }

  async function fetchFerramentasAfiacao() {
    try {
      const data = await invoke<FerramentasEmAfiacaoItem[]>("get_ferramentas_em_afiacao");
      setFerramentasAfiacao(data);
    } catch (err) {
      console.error("❌ Erro ao buscar dados de Ferramentas em Afiação:", err);
    }
  }

  const prioridadesCalc = useRef(false);

  useEffect(() => {
    SQLQuerry();
    fetchFormacao();
    fetchOcorerncias();
    fetchComparacao();
    fetchFerramentasAfiacao();

    buscarHorarioDoBackend();

    if (!prioridadesCalc.current) {
      calcularPrioridades();
      fetchFormacao();
      prioridadesCalc.current = true;
    }

    attRunners();

    const intervalId = setInterval(() => {
      SQLQuerry();
      fetchFormacao();
      fetchOcorerncias();
      fetchComparacao();
      fetchFerramentasAfiacao();

      buscarHorarioDoBackend();

      toast.dismiss();
      toast.info("⏱️ Atualização automática realizada", { toastId: "atualizacao" });
      // console.clear()
      const agora = new Date().toLocaleString();
      console.log(`⏱️ [${agora}] Executando atualização automática SQL...`);
    }, 90000);

    let unlisten: () => void;

    (async () => {
      unlisten = await listen("formacao-atualizada", async () => {
        await SQLQuerry();
        await new Promise((resolve) => setTimeout(resolve, 1000));
        await fetchFormacao();
        await fetchOcorerncias();
        await fetchComparacao();
        await fetchFerramentasAfiacao();

        await buscarHorarioDoBackend();

        toast.dismiss();
        toast.success("Formação atualizada após apontamento");
      });
    })();

    return () => {
      if (unlisten) unlisten();
      clearInterval(intervalId);
    };
  }, []);

  const openCreateApont = async () => {
    const webview = new WebviewWindow('apontamento', {
      title: 'Criar apontamento',
      width: 400,
      height: 350,
      url: "index.html/#/apontamento",
      alwaysOnTop: false,
      resizable: false,
      maximizable: false
    });
    
    webview.once('tauri://created', function () {
      console.log("Created!")
    });
    webview.once('tauri://error', function (e) {
      console.log("❌ Error", e)
    });
  };

  const openOrdens = async () => {
    const webview = new WebviewWindow('ordens', {
      title: 'Ordens de afiação',
      width: 1050,
      height: 650,
      url: "index.html/#/ordens",
    });

    webview.once('tauri://created', function () {
      console.log("Created!")
    });
    webview.once('tauri://error', function (e) {
      console.log("❌ Error", e)
    });
  }

  const openHistorico = async () => {
    const webview = new WebviewWindow('historico', {
      title: 'Histórico de apontamentos e refugos',
      width: 950,
      height: 600,
      url: "index.html/#/historico",
    });

    webview.once('tauri://created', function () {
      console.log("Created!")
    });
    webview.once('tauri://error', function (e) {
      console.log("❌ Error", e)
    });
  }

  async function abrirPastaExcel() {
    try {
      await invoke('abrir_excel', { caminho: "S:/TEC/Technical_Function/1.1.Process_Develop_Tools/03.Shared/02.Tooling_Center/01.Logistica/3. Ferramentas para Afiação/Lista Lotes de Afiação/Desenvolvimento/Database/formacaodelote.xlsm" });
      console.log("Arquivo do Excel aberto com sucesso");
    } catch (e) {
      console.error("❌ Erro ao abrir o Excel:", e);
    }
  }

  async function buscarHorarioDoBackend() {
    try {
      const horario = await invoke<string | null>("obter_horario_ultima_atualizacao");
      
      if (horario) {
        setUltimaAtualizacaoPrioridades(horario);
      } else {
        setUltimaAtualizacaoPrioridades(null);
      }
    } catch (e) {
      console.error("Erro ao buscar horário do banco:", e);
    }
  }

  async function calcularPrioridades() {
    try {
      setCalculandoPrioridades(true);
      console.log("Calculando prioridades...");
      
      const resultado = await invoke("calculo_prioridade");
      
      if (Array.isArray(resultado)) {
        setPrioridades(resultado);

        try {
          await invoke("salvar_horario_ultima_atualizacao");
          console.log("Horário salvo no banco de dados");
          
          // Buscar o horário recém-salvo para atualizar a tela
          await buscarHorarioDoBackend();
          
        } catch (e) {
          console.error("Erro ao salvar horário no banco:", e);
        }

        console.log("Resultado das prioridades:", resultado);
        toast.success("✅ Prioridades recalculadas com sucesso!");
      } else {
        console.error("Resultado não é um array:", resultado);
        setPrioridades([]);
        toast.error("❌ Formato de resposta inválido.");
      }
    } catch (e) {
      console.error("❌ Erro ao calcular as prioridades: ", e);
      setPrioridades([]);
      toast.error("❌ Falha ao calcular prioridades.");
    } finally {
      setCalculandoPrioridades(false);
    }
  }

  async function corrigirQuantidade(partNumber: number, novaQtd: number) {
    if (isNaN(novaQtd) || novaQtd < 0) {
      toast.dismiss();
      toast.error("❌ Quantidade inválida.")
      return;
    }
  
    try {
      const resultado = await invoke<string>("corrigir_qtd", {
        partNumber,
        novaQtd,
      });
      console.log(resultado);
      await fetchFormacao();
      await fetchComparacao();
      toast.dismiss();
      toast.success("Quantidade corrigida!")
    } catch (err) {
      // console.clear()
      console.error("Erro ao corrigir quantidade:", err);
      toast.dismiss();
      toast.error("❌ Erro ao corrigir quantidade.")
    }
  }

  function LinhaFormacao({
    item,
    comparacoes,
    prioridades,
    runners,
    corrigir
  }: {
    item: FormacaoItem;
    comparacoes: ComparacaoItem[];
    prioridades: PrioridadeItem[];
    runners: FerramentasRunners[];
    corrigir: (partNumber: number, novaQtd: number) => void;
  }) {
    const [inputQtd, setInputQtd] = useState("");
  
    const itemComparado = comparacoes.find(c => c.part_number === item.part_number);
    const prioridadeItem = (prioridades && Array.isArray(prioridades)) 
    ? prioridades.find(p => p.tool === item.part_number.toString())
    : null;

    const isRunner = runners.some(runner => runner.part_number === item.part_number);

    const status = itemComparado ? (itemComparado.status ? "🟢" : "🔴") : "⚪";
    const loteRecalculado = prioridadeItem?.lote_recalculado || false;
  
    return (
      <tr>
        <td style={{
            // APLICAR COR VERDE SE FOR RUNNER
            color: isRunner ? '#00aa00' : 'inherit',
          }}>
          {item.part_number}
        </td>
        <td>{item.qtd}</td>
        <td style={{ 
          color: loteRecalculado ? "red" : "grey", 
          fontSize: "0.8rem",
          fontWeight: loteRecalculado ? "bold" : "normal"
        }}>
          / {item.loteminimo ?? "⚪"}
          {loteRecalculado && " 🔄"}
        </td>
        <td style={{ fontSize: "0.8rem", color: "grey" }}>
          {item.loteminimo_original ?? "⚪"}
        </td>
        <td>{prioridadeItem ? prioridadeItem.prioridade : "N/A"}</td>
        <td>{status}</td>
        <td style={{textAlign: 'center', fontSize: "0.8rem", color: "grey" }}>
          {prioridadeItem? prioridadeItem.current_turnover : "N/A"} / {prioridadeItem? prioridadeItem.minimum_turnover : "N/A"}
        </td>
        <td style={{ display: "flex", justifyContent: "center", gap: "1vh" }}>
          <input
            style={{ width: "4vh" }}
            type="text"
            value={inputQtd}
            onChange={(e) => setInputQtd(e.target.value)}
          />
          <button
            style={{ width: "1.5vh", display: "flex", justifyContent: "center" }}
            onClick={() => corrigir(item.part_number, parseInt(inputQtd))}
          >
            ✔
          </button>
        </td>
      </tr>
    );
  }

  async function attRunners() {
    try {
      const anoAtual = new Date().getFullYear();
      const runnersData = await invoke<FerramentasRunners[]>("atualizar_runners", { 
        ano: anoAtual 
      });
      
      setRunners(runnersData);
      
      console.log('Runners carregados:', runnersData);
      toast.dismiss();
      toast.success("Runners atualizadas!", { toastId: "unique-toast" });

    } catch (error) {
      console.error("❌ Erro ao atualizar ferramentas runners:", error);
      toast.dismiss();
      toast.error("❌ Erro...", { toastId: "unique-toast" });
    }
  }
  
  async function abrirEmailOutlook() {
    try {
      const resultado = await invoke('enviar_email_refugos') as string;
      console.log(resultado);
      toast.dismiss();
      toast.success("Email aberto com anexo automático!", { toastId: "unique-toast" });
      
    } catch (error) {
      console.error("❌ Erro ao enviar email:", error);
      toast.dismiss();
      toast.error("❌ Erro...", { toastId: "unique-toast" });
    }
  }

  async function SQLQuerry() {
    try {
      const resultados = await invoke("sincronizar_ordens");
      console.log("Resultados:", resultados);
    } catch (err) {
      console.error("❌ Erro ao calcular", err);
    }
  }

  return (
    <main className="container">
      <ToastContainer
          position="top-right"
          autoClose={5000}
          hideProgressBar={false}
          newestOnTop={false}
          closeOnClick={true}
          rtl={false}
          theme="light"
          closeButton={false}
      />
      
      {/* Botão Hambúrguer */}
      <button 
        className={`hamburger-button ${sidebarOpen ? 'open' : ''}`}
        onClick={() => setSidebarOpen(!sidebarOpen)}
        title={sidebarOpen ? 'Fechar menu' : 'Abrir menu'}
      >
        <span></span>
        <span></span>
        <span></span>
      </button>

      {/* Overlay escuro */}
      <div 
        className={`sidebar-overlay ${sidebarOpen ? 'active' : ''}`}
        onClick={() => setSidebarOpen(false)}
      ></div>

      {/* Sidebar */}
      <nav className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <button style = {{borderLeft: '6px solid #33a8ff', paddingLeft: '16px'}} onClick={openCreateApont}>Apontamento</button>
        <button style = {{borderLeft: '6px solid #b233ff', paddingLeft: '16px'}} onClick={openHistorico}>Histórico</button>
        <button style = {{borderLeft: '6px solid #fff333', paddingLeft: '16px'}} onClick={openOrdens}>Ordens</button>
        <button style = {{borderLeft: '6px solid #ff5233', paddingLeft: '16px'}} onClick={abrirEmailOutlook}>Relatório de refugos</button>
        <button style = {{borderLeft: '6px solid #4CAF50', paddingLeft: '16px'}} onClick={abrirPastaExcel}>Planilha completa</button>
        <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', padding: '1rem 1rem 2rem 1rem', gap: '1rem' }}>
          {ultimaAtualizacaoPrioridades && (
            <div style={{ 
              fontSize: '12px', 
              color: '#666', 
              textAlign: 'center',
              marginBottom: '0.5rem',
              lineHeight: '1.2'
            }}>
              Última atualização de prioridades: <br />
              <strong>{ultimaAtualizacaoPrioridades}</strong>
            </div>
          )}
          <button style = {{borderLeft: '6px solid #b287fc', paddingLeft: '16px', fontSize: '15px', opacity: calculandoPrioridades ? 0.7 : 1, display: 'flex', alignItems: 'center', gap: '8px',}} onClick={calcularPrioridades} disabled={calculandoPrioridades}>
            {calculandoPrioridades && (
              <div className="loading-spinner-small"></div>
            )}
            {calculandoPrioridades ? 'Calculando...' : 'Recalcular prioridades'}
          </button>
          <button style = {{borderLeft: '6px solid #ffbb33', paddingLeft: '16px'}} onClick={refresh} >Atualizar</button>
        </div>
      </nav>

      <section className="content">
        <div className="formacao-container">
          <div className="formacao-header">
            <h2>Formação</h2>
            
            {/* NOVO SISTEMA DE FILTROS */}
            <div style={{ display: 'flex', gap: '1vh' }}>
              <input
                placeholder="Part Number..."
                value={filtros.texto}
                onChange={(e) => setFiltros({...filtros, texto: e.target.value})}
                style={{minWidth: '15vh', maxWidth: '15vh'}}
              />
              
              <input
                placeholder="Prioridade..."
                value={filtros.prioridade}
                onChange={(e) => setFiltros({...filtros, prioridade: e.target.value})}
                list="prioridades"
                style={{minWidth: '15vh', maxWidth: '15vh'}}
              />

              <datalist id="prioridades">
                {prioridadesUnicas.map(prioridade => (
                  <option key={prioridade} value={prioridade} />
                ))}
              </datalist>
              
              <input
                placeholder="Afiação..."
                value={filtros.tipoAfiacao}
                onChange={(e) => setFiltros({...filtros, tipoAfiacao: e.target.value})}
                list="tipos-afiacao"
                style={{minWidth: '15vh', maxWidth: '15vh'}}
              />

              <datalist id="tipos-afiacao">
                {tiposAfiacaoUnicos.map(tipo => (
                  <option key={tipo} value={tipo} />
                ))}
              </datalist>

              <input
                placeholder="Formou Lote?..."
                value={filtros.formouLote === 'todos' ? '' : filtros.formouLote === 'sim' ? 'Sim' : 'Não'}
                onChange={(e) => {
                  const valor = e.target.value.toLowerCase();
                  if (valor.includes('sim')) {
                    setFiltros({...filtros, formouLote: 'sim'});
                  } else if (valor.includes('não') || valor.includes('nao')) {
                    setFiltros({...filtros, formouLote: 'nao'});
                  } else {
                    setFiltros({...filtros, formouLote: 'todos'});
                  }
                }}
                list="formou-lote-options"
                style={{minWidth: '15vh', maxWidth: '15vh'}}
              />

              <datalist id="formou-lote-options">
                <option value="Todos" />
                <option value="Sim" />
                <option value="Não" />
              </datalist>
              
              <button onClick={limparFiltros}style={{minWidth: '5vh', maxWidth: '10vh', fontSize: '1.8vh' , display: 'flex', justifyContent: 'center', alignItems: 'center'}}>
                Limpar
              </button>
            </div>
            
          </div>
          
          <div className="formacao-table-wrapper">
            <table className="formacao-table">
              <thead>
                <tr>
                  <th>
                    Ferramenta
                    <ColumnFilter
                      values={dadosFiltrados.formacao.map(item => item.part_number.toString())}
                      selectedValues={filtroFormacaoFerramenta}
                      onFilterChange={setFiltroFormacaoFerramenta}
                      columnName="Ferramenta"
                      onSort={handleSort('formacao-ferramenta')}
                      sortDirection={sortColumn === 'formacao-ferramenta' ? sortDirection : null}
                    />
                  </th>
                  <th>
                    Qtd
                    <ColumnFilter
                      values={dadosFiltrados.formacao.map(item => item.qtd.toString())}
                      selectedValues={filtroFormacaoQtd}
                      onFilterChange={setFiltroFormacaoQtd}
                      columnName="Qtd"
                      onSort={handleSort('formacao-qtd')}
                      sortDirection={sortColumn === 'formacao-qtd' ? sortDirection : null}
                    />
                  </th>
                  <th>
                    Lote Min.
                    <ColumnFilter
                      values={dadosFiltrados.formacao.map(item => (item.loteminimo ?? "⚪").toString())}
                      selectedValues={filtroFormacaoLoteMin}
                      onFilterChange={setFiltroFormacaoLoteMin}
                      columnName="Lote Min."
                      onSort={handleSort('formacao-lotemin')}
                      sortDirection={sortColumn === 'formacao-lotemin' ? sortDirection : null}
                    />
                  </th>
                  <th></th>
                  <th>
                    Prioridade
                    <ColumnFilter
                      values={dadosFiltrados.formacao.map(item => {
                        const prioridadeItem = prioridades?.find(
                          p => p.tool === item.part_number.toString()
                        );
                        return prioridadeItem ? prioridadeItem.prioridade : "N/A";
                      })}
                      selectedValues={filtroFormacaoPrioridade}
                      onFilterChange={setFiltroFormacaoPrioridade}
                      columnName="Prioridade"
                      onSort={handleSort('formacao-prioridade')}
                      sortDirection={sortColumn === 'formacao-prioridade' ? sortDirection : null}
                    />
                  </th>
                  <th></th>
                  <th>
                    Giro Atual / Mínimo
                    <NumericFilter
                      values={dadosFiltrados.formacao.map(item => {
                        const prioridadeItem = prioridades?.find(
                          p => p.tool === item.part_number.toString()
                        );
                        if (!prioridadeItem) return NaN;
                        const giroAtual = parseFloat(prioridadeItem.current_turnover);
                        return isNaN(giroAtual) ? NaN : giroAtual;
                      }).filter(v => !isNaN(v))}
                      currentFilter={filtroFormacaoGiro}
                      onFilterChange={setFiltroFormacaoGiro}
                      columnName="Giro Atual"
                      onSort={handleSort('formacao-giro')}
                      sortDirection={sortColumn === 'formacao-giro' ? sortDirection : null}
                    />
                  </th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {dadosOrdenados.formacao.map((item, index) => (
                  <LinhaFormacao
                    key={index}
                    item={item}
                    comparacoes={comparacoes}
                    prioridades={prioridades}
                    runners={runners}
                    corrigir={corrigirQuantidade}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </div>
        
        <div className="info-container">
          <div className="ocorrencias-container">
            <div className="ocorrencias-header">
              <h2>Ocorrências</h2>
            </div>
            <div className="ocorrencias-table-wrapper">
              <table className="ocorrencias-table">
                <thead>
                  <tr>
                    <th>
                      Ferramenta
                      <ColumnFilter
                        values={dadosFiltrados.ocorrencias.map(item => item.part_number.toString())}
                        selectedValues={filtroOcorrenciaFerramenta}
                        onFilterChange={setFiltroOcorrenciaFerramenta}
                        columnName="Ferramenta"
                        onSort={handleSort('ocorrencia-ferramenta')}
                        sortDirection={sortColumn === 'ocorrencia-ferramenta' ? sortDirection : null}
                      />
                    </th>
                    <th>
                      SapOrderNumber
                      <ColumnFilter
                        values={dadosFiltrados.ocorrencias.map(item => item.saporder_number.toString())}
                        selectedValues={filtroOcorrenciaOrdem}
                        onFilterChange={setFiltroOcorrenciaOrdem}
                        columnName="SapOrderNumber"
                        onSort={handleSort('ocorrencia-ordem')}
                        sortDirection={sortColumn === 'ocorrencia-ordem' ? sortDirection : null}
                      />
                    </th>
                    <th>
                      Data
                      <ColumnFilter
                        values={dadosFiltrados.ocorrencias.map(item => formatarData(item.data))}
                        selectedValues={filtroOcorrenciaData}
                        onFilterChange={setFiltroOcorrenciaData}
                        columnName="Data"
                        onSort={handleSort('ocorrencia-data')}
                        sortDirection={sortColumn === 'ocorrencia-data' ? sortDirection : null}
                      />
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {dadosOrdenados.ocorrencias.map((item, index) => (
                    <tr key={index}>
                      <td>{item.part_number}</td>
                      <td>{item.saporder_number}</td>
                      <td>{formatarData(item.data)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          
          <div className="afiacao-container">
            <div className="afiacao-header">
              <h2>Ferramentas em afiação</h2>
            </div>
            <div className="afiacao-table-wrapper">
              <table className="afiacao-table">
                <thead>
                  <tr>
                    <th>
                      Ferramenta
                      <ColumnFilter
                        values={dadosFiltrados.afiacao.map(item => item.part_number.toString())}
                        selectedValues={filtroAfiacaoFerramenta}
                        onFilterChange={setFiltroAfiacaoFerramenta}
                        columnName="Ferramenta"
                        onSort={handleSort('afiacao-ferramenta')}
                        sortDirection={sortColumn === 'afiacao-ferramenta' ? sortDirection : null}
                      />
                    </th>
                    <th>
                      Quantidade
                      <ColumnFilter
                        values={dadosFiltrados.afiacao.map(item => item.qtd.toString())}
                        selectedValues={filtroAfiacaoQtd}
                        onFilterChange={setFiltroAfiacaoQtd}
                        columnName="Quantidade"
                        onSort={handleSort('afiacao-qtd')}
                        sortDirection={sortColumn === 'afiacao-qtd' ? sortDirection : null}
                      />
                    </th>
                    <th>
                      Tipo
                      <ColumnFilter
                        values={dadosFiltrados.afiacao.map(item => item.tipo)}
                        selectedValues={filtroAfiacaoTipo}
                        onFilterChange={setFiltroAfiacaoTipo}
                        columnName="Tipo"
                        onSort={handleSort('afiacao-tipo')}
                        sortDirection={sortColumn === 'afiacao-tipo' ? sortDirection : null}
                      />
                    </th>
                    <th>
                      Ordens
                      <ColumnFilter
                        values={dadosFiltrados.afiacao.map(item => item.qtd_ordens.toString())}
                        selectedValues={filtroAfiacaoOrdens}
                        onFilterChange={setFiltroAfiacaoOrdens}
                        columnName="Ordens"
                        onSort={handleSort('afiacao-ordens')}
                        sortDirection={sortColumn === 'afiacao-ordens' ? sortDirection : null}
                      />
                    </th>
                    <th>
                      Data Abertura
                      <ColumnFilter
                        values={dadosFiltrados.afiacao.map(item => formatarDataSimples(item.data_abertura_mais_antiga))}
                        selectedValues={filtroAfiacaoData}
                        onFilterChange={setFiltroAfiacaoData}
                        columnName="Data Abertura"
                        onSort={handleSort('afiacao-data')}
                        sortDirection={sortColumn === 'afiacao-data' ? sortDirection : null}
                      />
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {dadosOrdenados.afiacao.map((item, index) => (
                    <tr key={index}>
                      <td>{item.part_number}</td>
                      <td>{item.qtd}</td>
                      <td>{item.tipo}</td>
                      <td>{item.qtd_ordens}</td>
                      <td style={{ fontSize: '0.75rem', color: '#666' }}>{formatarDataSimples(item.data_abertura_mais_antiga)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="tabela-total">
                <span>
                  <strong>Total de ferramentas:</strong> {dadosOrdenados.afiacao.reduce((acc, curr) => acc + curr.qtd, 0)}
                </span>
                <span>
                  <strong>Total de ordens:</strong> {dadosOrdenados.afiacao.reduce((acc, curr) => acc + curr.qtd_ordens, 0)}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}

export default App;