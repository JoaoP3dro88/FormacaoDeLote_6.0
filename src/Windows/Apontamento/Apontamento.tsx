import { useState, useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import "../../App.css";
import { emit } from "@tauri-apps/api/event";
import { toast, ToastContainer } from "react-toastify";

function Apontamento() {
  const [partNumber, setPartNumber] = useState("");
  const [quantidade, setQuantidade] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [partNumbersList, setPartNumbersList] = useState<number[]>([]);
  const [filteredPartNumbers, setFilteredPartNumbers] = useState<number[]>([]);

  const quantidadeRef = useRef<HTMLInputElement>(null);
  const partNumberRef = useRef<HTMLInputElement>(null);

  function resetForm() {
    setPartNumber("");
    setQuantidade("");
    setFilteredPartNumbers(partNumbersList); // Reset para lista completa
    partNumberRef.current?.focus();
  }

  useEffect(() => {
    async function fetchPartNumbers() {
      try {
        const partNumbers = await invoke<number[]>("get_partnumbers");
        setPartNumbersList(partNumbers);
        setFilteredPartNumbers(partNumbers); // Inicializa com lista completa
      } catch (error) {
        console.error("Erro ao buscar PartNumbers:", error);
      }
    }

    fetchPartNumbers();
  }, []);

  function handlePartNumberChange(e: React.ChangeEvent<HTMLInputElement>) {
    const value = e.target.value;
    setPartNumber(value);

    // Filtrar apenas PartNumbers que terminam com o valor digitado
    if (value) {
      const filtered = partNumbersList.filter(pn => 
        pn.toString().endsWith(value)
      );
      setFilteredPartNumbers(filtered);
    } else {
      setFilteredPartNumbers(partNumbersList); // Mostra todos se campo vazio
    }

    // Detectar se o valor já é um PartNumber válido
    if (partNumbersList.includes(parseInt(value))) {
      quantidadeRef.current?.focus();
    }
  }

  async function createApontamento() {
    try {
      const result = await invoke("create_apontamento", {
        partNumber: parseInt(partNumber),
        quantidade: parseInt(quantidade),
      });
      setMensagem(`Apontamento criado: ${result}`);
      toast.dismiss();
      toast.success("Apontamento criado com sucesso!", { toastId: "unique-toast" });
      await emit("formacao-atualizada");
      resetForm();
    } catch (error) {
      setMensagem(`Erro ao apontar: ${error}`);
      toast.dismiss();
      toast.error("Erro ao criar apontamento...", { toastId: "unique-toast" });
      console.log(mensagem);
    }
  }

  async function createRefugo() {
    try {
      const result = await invoke("create_refugo", {
        partNumber: parseInt(partNumber),
        quantidade: parseInt(quantidade),
      });
      setMensagem(`Refugo criado: ${result}`);
      toast.dismiss();
      toast.success("Refugo criado com sucesso!", { toastId: "unique-toast" });
      resetForm();
    } catch (error) {
      setMensagem(`Erro ao refugar: ${error}`);
      toast.dismiss();
      toast.error("Erro ao criar refugo...", { toastId: "unique-toast" });
      console.log(mensagem);
    }
  }

  return (
    <main className="container-apontamento">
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
      <section className="form-content">
        <h1>Registrar Apontamento</h1>

        <div className="form-group">
          <label>PartNumber</label>
          <input
            ref={partNumberRef}
            type="text"
            list="partnumbers"
            value={partNumber}
            onChange={handlePartNumberChange}
            placeholder="Digite ou selecione o PartNumber..."
          />
          <datalist id="partnumbers">
            {filteredPartNumbers.map((pn) => (
              <option key={pn} value={pn} />
            ))}
          </datalist>
        </div>

        <div className="form-group">
          <label>Quantidade</label>
          <input
            ref={quantidadeRef}
            type="number"
            value={quantidade}
            onChange={(e) => setQuantidade(e.target.value)}
            placeholder="Digite a quantidade..."
          />
        </div>

        <div className="button-group">
          <button
            style={{
              backgroundColor:
                !partNumber || !quantidade || isNaN(Number(partNumber)) || isNaN(Number(quantidade))
                  ? "#a8d5a0"
                  : "#6fd95e",
              cursor:
                !partNumber || !quantidade || isNaN(Number(partNumber)) || isNaN(Number(quantidade))
                  ? "not-allowed"
                  : "pointer",
                color: "white",
            }}
            onClick={createApontamento}
            disabled={
              !partNumber ||
              !quantidade ||
              isNaN(Number(partNumber)) ||
              isNaN(Number(quantidade))
            }
          >
            Apontar
          </button>
          <button
            style={{
              backgroundColor:
                !partNumber || !quantidade || isNaN(Number(partNumber)) || isNaN(Number(quantidade))
                  ? "#f2a0a0"
                  : "#e74040",
              cursor:
                !partNumber || !quantidade || isNaN(Number(partNumber)) || isNaN(Number(quantidade))
                  ? "not-allowed"
                  : "pointer",
              color: "white",
            }}
            onClick={createRefugo}
            disabled={
              !partNumber ||
              !quantidade ||
              isNaN(Number(partNumber)) ||
              isNaN(Number(quantidade))
            }
          >
            Refugar
          </button>
        </div>

        {/* {mensagem && <p>{mensagem}</p>} */}
      </section>
    </main>
  );
}

export default Apontamento;