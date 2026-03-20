import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";

type ApontamentoItem = {
    part_number: number,
    qtd: number,
    data: string
}

type RefugoItem = {
    part_number: number,
    qtd: number,
    data: string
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


function Historico() {
    const [apontamentos, setApontamentos] = useState<ApontamentoItem[]>([]);
    const [refugos, setRefugos] = useState<RefugoItem[]>([]);
    const [filtroApontamentos, setFiltroApontamentos] = useState("");

    // Paginação separada
    const [paginaApontamentos, setPaginaApontamentos] = useState(1);
    const [paginaRefugos, setPaginaRefugos] = useState(1);

    const itensPorPagina = 50;

    // --- Apontamentos ---
    const apontamentosOrdenados = [...apontamentos].sort((a, b) => {
        return new Date(b.data).getTime() - new Date(a.data).getTime();
    });

    const apontamentosFiltrados = apontamentosOrdenados.filter(item =>
        item.part_number.toString().endsWith(filtroApontamentos)
    );


    const apontamentosPaginados = apontamentosFiltrados.slice(
        (paginaApontamentos - 1) * itensPorPagina,
        paginaApontamentos * itensPorPagina
    );

    // --- Refugos ---
    const refugosOrdenados = [...refugos].sort((a, b) => {
        return new Date(b.data).getTime() - new Date(a.data).getTime();
    });

    const refugosFiltrados = refugosOrdenados.filter(item =>
        item.part_number.toString().endsWith(filtroApontamentos)
    );


    const refugosPaginados = refugosFiltrados.slice(
        (paginaRefugos - 1) * itensPorPagina,
        paginaRefugos * itensPorPagina
    );

    // --- Fetch ---
    async function fetchApontamentos() {
        try {
            const data = await invoke<ApontamentoItem[]>("get_apontamentos");
            setApontamentos(data);
        } catch (err) {
            console.error("Erro ao buscar dados de Apontamentos", err);
        }
    }

    async function fetchRefugos() {
        try {
            const data = await invoke<RefugoItem[]>("get_refugos");
            setRefugos(data);
        } catch (err) {
            console.error("Erro ao buscar dados de Refugos", err);
        }
    }

    useEffect(() => {
        fetchApontamentos();
        fetchRefugos();
    }, []);

    return (
        <main>
            <section className="historico-content">
                {/* Apontamentos */}
                <div className="apontamentos-container">
                    <div className="apontamentos-header">
                        <h2>Apontamentos</h2>
                    </div>
                    <div className="apontamentos-table-wrapper">
                        <table className="apontamentos-table">
                            <thead>
                                <th>Ferramenta</th>
                                <th>Qtd</th>
                                <th>Data</th>
                            </thead>
                            <tbody>
                                {apontamentosPaginados.map((item, index) => (
                                    <tr key={index}>
                                        <td>{item.part_number}</td>
                                        <td>{item.qtd}</td>
                                        <td>{formatarData(item.data)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <div className="pagination">
                        <button
                            onClick={() => setPaginaApontamentos(p => Math.max(p - 1, 1))}
                            disabled={paginaApontamentos === 1}
                        >
                            Anterior
                        </button>
                        <span>Página {paginaApontamentos}</span>
                        <button
                            onClick={() =>
                                setPaginaApontamentos(p =>
                                    p * itensPorPagina < apontamentosFiltrados.length ? p + 1 : p
                                )
                            }
                            disabled={paginaApontamentos * itensPorPagina >= apontamentosFiltrados.length}
                        >
                            Próxima
                        </button>
                    </div>
                </div>

                {/* Refugos */}
                <div className="refugos-container">
                    <div className="refugos-header">
                        <h2>Refugos</h2>
                        <input
                            placeholder="PartNumber..."
                            value={filtroApontamentos}
                            onChange={(e) => {
                                setFiltroApontamentos(e.target.value);
                                setPaginaApontamentos(1);
                                setPaginaRefugos(1);
                            }}
                        />
                    </div>
                    <div className="refugos-table-wrapper">
                        <table className="refugos-table">
                            <thead>
                                <th>Ferramenta</th>
                                <th>Qtd</th>
                                <th>Data</th>
                            </thead>
                            <tbody>
                                {refugosPaginados.map((item, index) => (
                                    <tr key={index}>
                                        <td>{item.part_number}</td>
                                        <td>{item.qtd}</td>
                                        <td>{formatarData(item.data)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <div className="pagination">
                        <button
                            onClick={() => setPaginaRefugos(p => Math.max(p - 1, 1))}
                            disabled={paginaRefugos === 1}
                        >
                            Anterior
                        </button>
                        <span>Página {paginaRefugos}</span>
                        <button
                            onClick={() =>
                                setPaginaRefugos(p =>
                                    p * itensPorPagina < refugosFiltrados.length ? p + 1 : p
                                )
                            }
                            disabled={paginaRefugos * itensPorPagina >= refugosFiltrados.length}
                        >
                            Próxima
                        </button>
                    </div>
                </div>
            </section>
        </main>
    );
}

export default Historico;
