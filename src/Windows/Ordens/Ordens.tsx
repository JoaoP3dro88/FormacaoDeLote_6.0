import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";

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


    const ordensOrdenadas = [...ordens].sort((a, b) => {
        return new Date(b.data_modificacao).getTime() - new Date(a.data_modificacao).getTime();
    });
    
    const ordensFiltradas = ordensOrdenadas.filter(item => {
        const dataMod = formatarData(item.data_modificacao).toLowerCase();
        const dataAbert = formatarData(item.data_abertura).toLowerCase();

        return (
            item.part_number.toString().endsWith(filtro) ||
            item.saporder_number.toString().includes(filtro) ||
            dataMod.includes(filtro.toLowerCase()) ||
            dataAbert.includes(filtro.toLowerCase())
        );
    });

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
                                    <th>Ferramenta</th>
                                    <th>SapOrderNumber</th>
                                    <th>Qtd</th>
                                    <th>Descrição</th>
                                    <th>Data</th>
                                </thead>
                                <tbody>
                                    {ordensFiltradas.map((item, index) => 
                                        <tr key={index}>
                                            <td>{item.part_number}</td>
                                            <td>{item.saporder_number}</td>
                                            <td>{item.qtd}</td>
                                            <td>{item.status}</td>
                                            <td>{formatarData(item.data_abertura)}</td>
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