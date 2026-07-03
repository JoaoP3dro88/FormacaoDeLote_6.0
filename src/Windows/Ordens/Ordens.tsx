import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import ColumnFilter from "../../components/ColumnFilter";

type OrdemItem = {
    part_number: number,
    saporder_number: number,
    qtd: number,
    data_abertura: string,
    data_modificacao: string,
    status: string
}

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


function Ordens() {
    const [ordens, setOrdens] = useState<OrdemItem[]>([]);
    const [filtro, setFiltro] = useState("");
    const [loading, setLoading] = useState(true);

    // Estados para filtros de coluna
    const [filtroFerramenta, setFiltroFerramenta] = useState<Set<string>>(new Set());
    const [filtroOrdem, setFiltroOrdem] = useState<Set<string>>(new Set());
    const [filtroQtd, setFiltroQtd] = useState<Set<string>>(new Set());
    const [filtroStatus, setFiltroStatus] = useState<Set<string>>(new Set());
    const [filtroDataAbertura, setFiltroDataAbertura] = useState<Set<string>>(new Set());
    const [filtroDataModificacao, setFiltroDataModificacao] = useState<Set<string>>(new Set());


    const ordensOrdenadas = [...ordens].sort((a, b) => {
        return new Date(b.data_modificacao).getTime() - new Date(a.data_modificacao).getTime();
    });
    
    // Aplicar filtro de busca de texto
    let ordensFiltradas = ordensOrdenadas.filter(item => {
        const dataMod = formatarData(item.data_modificacao).toLowerCase();
        const dataAbert = formatarData(item.data_abertura).toLowerCase();

        return (
            item.part_number.toString().endsWith(filtro) ||
            item.saporder_number.toString().includes(filtro) ||
            dataMod.includes(filtro.toLowerCase()) ||
            dataAbert.includes(filtro.toLowerCase())
        );
    });

    // Aplicar filtros de coluna
    if (filtroFerramenta.size > 0) {
        ordensFiltradas = ordensFiltradas.filter(item =>
            filtroFerramenta.has(item.part_number.toString())
        );
    }
    if (filtroOrdem.size > 0) {
        ordensFiltradas = ordensFiltradas.filter(item =>
            filtroOrdem.has(item.saporder_number.toString())
        );
    }
    if (filtroQtd.size > 0) {
        ordensFiltradas = ordensFiltradas.filter(item =>
            filtroQtd.has(item.qtd.toString())
        );
    }
    if (filtroStatus.size > 0) {
        ordensFiltradas = ordensFiltradas.filter(item =>
            filtroStatus.has(item.status)
        );
    }
    if (filtroDataAbertura.size > 0) {
        ordensFiltradas = ordensFiltradas.filter(item =>
            filtroDataAbertura.has(formatarData(item.data_abertura))
        );
    }
    if (filtroDataModificacao.size > 0) {
        ordensFiltradas = ordensFiltradas.filter(item =>
            filtroDataModificacao.has(formatarData(item.data_modificacao))
        );
    }

    async function fetchOrdens() {
        setLoading(true); // inicia o loading
        try {
            const data = await invoke<OrdemItem[]>("get_ordens_completo");
            setOrdens(data);
        } catch (err) {
            console.error("Erro ao buscar dados de Ordens", err);
        } finally {
            setLoading(false); // encerra o loading
        }
    }

    useEffect(() => {
        fetchOrdens();
    }, []);

    return(
        <main>
            <section className="ordens-content">
                <div className="ordens-container">
                    <div className="ordens-header">
                        <h2>Ordens de afiação</h2>
                        <input 
                        placeholder="PartNumber ou Ordem..."
                        value={filtro}
                        onChange={(e) => setFiltro(e.target.value)}
                        />
                    </div>
                    {loading ? (
                        <div className="ordens-loading">
                            <div className="spinner"></div>
                        </div>
                    ) : (
                        <div className="ordens-table-wrapper">
                            <table className="ordens-table">
                                <thead>
                                    <tr>
                                        <th>
                                            Ferramenta
                                            <ColumnFilter
                                                values={ordensOrdenadas.map(item => item.part_number.toString())}
                                                selectedValues={filtroFerramenta}
                                                onFilterChange={setFiltroFerramenta}
                                                columnName="Ferramenta"
                                            />
                                        </th>
                                        <th>
                                            SapOrderNumber
                                            <ColumnFilter
                                                values={ordensOrdenadas.map(item => item.saporder_number.toString())}
                                                selectedValues={filtroOrdem}
                                                onFilterChange={setFiltroOrdem}
                                                columnName="SapOrderNumber"
                                            />
                                        </th>
                                        <th>
                                            Qtd
                                            <ColumnFilter
                                                values={ordensOrdenadas.map(item => item.qtd.toString())}
                                                selectedValues={filtroQtd}
                                                onFilterChange={setFiltroQtd}
                                                columnName="Qtd"
                                            />
                                        </th>
                                        <th>
                                            Descrição
                                            <ColumnFilter
                                                values={ordensOrdenadas.map(item => item.status)}
                                                selectedValues={filtroStatus}
                                                onFilterChange={setFiltroStatus}
                                                columnName="Descrição"
                                            />
                                        </th>
                                        <th>
                                            Data Abertura
                                            <ColumnFilter
                                                values={ordensOrdenadas.map(item => formatarData(item.data_abertura))}
                                                selectedValues={filtroDataAbertura}
                                                onFilterChange={setFiltroDataAbertura}
                                                columnName="Data Abertura"
                                            />
                                        </th>
                                        <th>
                                            Data Modificação
                                            <ColumnFilter
                                                values={ordensOrdenadas.map(item => formatarData(item.data_modificacao))}
                                                selectedValues={filtroDataModificacao}
                                                onFilterChange={setFiltroDataModificacao}
                                                columnName="Data Modificação"
                                            />
                                        </th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {ordensFiltradas.map((item, index) => 
                                        <tr key={index}>
                                            <td>{item.part_number}</td>
                                            <td>{item.saporder_number}</td>
                                            <td>{item.qtd}</td>
                                            <td>{item.status}</td>
                                            <td>{formatarData(item.data_abertura)}</td>
                                            <td>{formatarData(item.data_modificacao)}</td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </section>
        </main>
    );
}

export default Ordens;