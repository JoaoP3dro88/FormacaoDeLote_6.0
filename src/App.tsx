import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import "./App.css";
import { useEffect, useRef, useState, useMemo } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { toast, ToastContainer } from "react-toastify";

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

// Função para aplicar filtros cruzados - VERSÃO COM MÚLTIPLOS FILTROS
const aplicarFiltrosCruzados = (
  formacao: FormacaoItem[],
  ferramentasAfiacao: FerramentasEmAfiacaoItem[],
  ocorrencias: OcorrenciaItem[],
  prioridades: PrioridadeItem[],
  filtros: FiltrosState
) => {
  const { texto, prioridade, tipoAfiacao } = filtros;
  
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
  
  // 3. APLICAR FILTRO DE TIPO DE AFIAÇÃO (se existir)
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
  
  // 4. ORDENAÇÃO DA FORMAÇÃO - SEM FILTROS, ORDENA POR PRIORIDADE E ÍNDICE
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
  
  // 5. FILTRAR OCORRÊNCIAS
  const ocorrenciasOrdenadas = [...(ocorrencias || [])].sort((a, b) =>
    new Date(b.data).getTime() - new Date(a.data).getTime()
  );
  
  let ocorrenciasFiltradas = ocorrenciasOrdenadas;
  
  // Se há qualquer filtro ativo, filtrar ocorrências baseado na formação final
  if (texto.trim() || prioridade.trim() || tipoAfiacao.trim()) {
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
    tipoAfiacao: ''
  });

  // Aplicar filtros usando useMemo para otimização
  const dadosFiltrados = useMemo(() => 
    aplicarFiltrosCruzados(formacao, ferramentasAfiacao, ocorrencias, prioridades, filtros),
    [formacao, ferramentasAfiacao, ocorrencias, prioridades, filtros]
  );

  // Função para limpar todos os filtros
  const limparFiltros = () => {
    setFiltros({
      texto: '',
      prioridade: '',
      tipoAfiacao: ''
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
      <nav className="sidebar">
        <button style = {{borderLeft: '6px solid #33a8ff', paddingLeft: '16px'}} onClick={openCreateApont}>Apontamento</button>
        <button style = {{borderLeft: '6px solid #b233ff', paddingLeft: '16px'}} onClick={openHistorico}>Histórico</button>
        <button style = {{borderLeft: '6px solid #fff333', paddingLeft: '16px'}} onClick={openOrdens}>Ordens</button>
        <button style = {{borderLeft: '6px solid #ff5233', paddingLeft: '16px'}} onClick={abrirEmailOutlook}>Relatório de refugos</button>
        <button style = {{borderLeft: '6px solid #4CAF50', paddingLeft: '16px'}} onClick={abrirPastaExcel}>Planilha completa</button>
        <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', padding: '1rem', gap: '1rem' }}>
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
              
              <button onClick={limparFiltros}style={{minWidth: '5vh', maxWidth: '10vh', fontSize: '1.8vh' , display: 'flex', justifyContent: 'center', alignItems: 'center'}}>
                Limpar
              </button>
            </div>
            
          </div>
          
          <div className="formacao-table-wrapper">
            <table className="formacao-table">
              <thead>
                <tr>
                  <th>Ferramenta</th>
                  <th>Qtd</th>
                  <th>Lote Min.</th>
                  <th></th>
                  <th>Prioridade</th>
                  <th></th>
                  <th>Giro Atual / Mínimo</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {dadosFiltrados.formacao.map((item, index) => (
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
                    <th>Ferramenta</th>
                    <th>SapOrderNumber</th>
                    <th>Data</th>
                  </tr>
                </thead>
                <tbody>
                  {dadosFiltrados.ocorrencias.map((item, index) => (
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
                    <th>Ferramenta</th>
                    <th>Quantidade</th>
                    <th>Tipo</th>
                    <th>Ordens</th>
                  </tr>
                </thead>
                <tbody>
                  {dadosFiltrados.afiacao.map((item, index) => (
                    <tr key={index}>
                      <td>{item.part_number}</td>
                      <td>{item.qtd}</td>
                      <td>{item.tipo}</td>
                      <td>{item.qtd_ordens}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="tabela-total">
                <strong>Total:</strong>
                <span>
                  {dadosFiltrados.afiacao.reduce((acc, curr) => acc + curr.qtd, 0)}
                </span>
                <span>
                  {dadosFiltrados.afiacao.reduce((acc, curr) => acc + curr.qtd_ordens, 0)}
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