use std::{env, fs::File, io::Write, process::Command};
use std::collections::HashSet;
use std::time::Instant;

use rusqlite::{params, Connection, OptionalExtension};
use chrono::{Local, NaiveDateTime};
use ::serde::Deserialize;
use tauri::{command};

use tiberius::{AuthMethod, Client, Config, QueryItem};
use tokio::net::TcpStream;
use tokio_util::compat::TokioAsyncReadCompatExt;
use futures::{TryStreamExt};


// Conexão com o banco ===================================================
fn get_db_connection() -> Result<Connection, String> {
    Connection::open("S:/TEC/Technical_Function/1.1.Process_Develop_Tools/03.Shared/02.Tooling_Center/01.Logistica/3. Ferramentas para Afiação/Lista Lotes de Afiação/Desenvolvimento/Database/formacaodeloteDATA.db")
        .map_err(|e| e.to_string())
}
// =======================================================================


// Funções para criar Apontamentos e Refugos =============================
#[command]
fn create_apontamento(part_number: i64, quantidade: i32) -> Result<String, String> {
    if part_number <= 0 || quantidade <= 0 {
        return Err("❌ PartNumber e Quantidade devem ser maiores que zero.".into());
    }

    let mut conn = get_db_connection()?;
    let now = Local::now().format("%Y-%m-%d %H:%M:%S").to_string();

    let tx = conn.transaction().map_err(|e| e.to_string())?;

    // 1. Insere o apontamento
    tx.execute(
        "INSERT INTO Apontamentos (PartNumber, Qtd, Data) VALUES (?1, ?2, ?3)",
        params![part_number, quantidade, now],
    ).map_err(|e| e.to_string())?;

    // // 2. Atualiza a Qtd e a data na tabela Formacao, se o PartNumber já existir
    // let rows_affected = tx.execute(
    //     "UPDATE Formacao SET Qtd = Qtd + ?1, UltimaAtualizacao = ?2 WHERE PartNumber = ?3",
    //     params![quantidade, now, part_number],
    // ).map_err(|e| e.to_string())?;

    // if rows_affected == 0 {
    //     return Err("❌ PartNumber não encontrado na tabela Formacao.".into());
    // }

    tx.commit().map_err(|e| e.to_string())?;

    Ok(format!("✅ Apontamento feito para PN {} com quantidade {}", part_number, quantidade))
}

#[command]
fn create_refugo(part_number: i64, quantidade: i32) -> Result<String, String> {
    if part_number <= 0 || quantidade <= 0 {
        return Err("❌ PartNumber e Quantidade devem ser maiores que zero.".into());
    }
    
    let conn = get_db_connection()?;
    let now = Local::now().format("%Y-%m-%d %H:%M:%S").to_string();

    conn.execute(
        "INSERT INTO Refugos (PartNumber, Qtd, Data) VALUES (?1, ?2, ?3)",
        params![part_number, quantidade, now],
    )
    .map_err(|e| e.to_string())?;

    Ok(format!("⚠️ Refugo registrado para PN {} com quantidade {}", part_number, quantidade))
}
// =======================================================================


// Função que retorna todos os PN da formacao ============================
#[command]
fn get_partnumbers() -> Result<Vec<i64>, String> {
    let conn = get_db_connection()?;
    
    let mut stmt = conn.prepare("SELECT DISTINCT PartNumber FROM Formacao")
        .map_err(|e| e.to_string())?;

    let partnumbers_iter = stmt.query_map([], |row| row.get(0))
        .map_err(|e| e.to_string())?;

    let mut partnumbers = Vec::new();
    for partnumber_result in partnumbers_iter {
        let partnumber: i64 = partnumber_result.map_err(|e| e.to_string())?;
        partnumbers.push(partnumber);
    }

    Ok(partnumbers)
}
// =======================================================================


// Função que retorna itens da tabela Formacao ===========================
#[derive(serde::Serialize)]
struct FormacaoEntry {
    part_number: i64,
    qtd: i32,
    loteminimo: Option<i64>,
    loteminimo_original: Option<i64>,
}
#[command]
fn get_formacao() -> Result<Vec<FormacaoEntry>, String> {
    let conn = get_db_connection()?;
    let mut stmt = conn.prepare("
        SELECT 
            f.PartNumber, 
            f.Qtd, 
            l.LoteMinimo,
            lo.LoteMinimo as LoteMinimoOriginal
        FROM Formacao f
        LEFT JOIN LoteMinimo l ON f.PartNumber = l.PartNumber
        LEFT JOIN LoteMinimoOriginal lo ON f.PartNumber = lo.PartNumber
    ").map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map([], |row| {
            Ok(FormacaoEntry {
                part_number: row.get(0)?,
                qtd: row.get(1)?,
                loteminimo: row.get(2).ok(),
                loteminimo_original: row.get(3).ok(),
            })
        })
        .map_err(|e| e.to_string())?;

    let mut result = Vec::new();
    for row in rows {
        result.push(row.map_err(|e| e.to_string())?);
    }

    Ok(result)
}
// =======================================================================


// Função que retorna itens da tabela de Ocorrencias =====================
#[derive(serde::Serialize)]
struct OcorrenciaEntry {
    part_number: i64,
    saporder_number: i64,
    data: String
}
#[command]
fn get_ocorrencias() -> Result<Vec<OcorrenciaEntry>, String> {
    let conn = get_db_connection()?;
    let mut stmt = conn
        .prepare("SELECT PartNumber, SapOrderNumber, Data FROM Ocorrencias WHERE Status = 'Pendente'")
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map([], |row| {
            let part_number: i64 = row.get(0)?;
            let saporder_number: i64 = row.get(1)?;
            let data_str: String = row.get(2)?;

            Ok(OcorrenciaEntry {
                part_number,
                saporder_number,
                data: data_str,
            })
        })
        .map_err(|e| e.to_string())?;

    let mut result = Vec::new();
    for row in rows {
        result.push(row.map_err(|e| e.to_string())?);
    }

    Ok(result)
}
// =======================================================================


// Função que retorna itens da tabela LoteMinimo =========================
#[derive(serde::Serialize)]
struct LoteMinEntry {
    part_number: i64,
    loteminimo: i64
}
#[command]
fn get_loteminimo() -> Result<Vec<LoteMinEntry>, String> {
    let conn = get_db_connection()?;
    let mut stmt = conn
        .prepare("SELECT PartNumber, LoteMinimo FROM LoteMinimo")
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map([], |row| {
            Ok(LoteMinEntry {
                part_number: row.get(0)?,
                loteminimo: row.get(1)?,
            })
        })
        .map_err(|e| e.to_string())?;

    let mut result = Vec::new();
    for row in rows {
        result.push(row.map_err(|e| e.to_string())?);
    }

    Ok(result)
}
// =======================================================================


// Função que retorna o lote minimo de uma ferramenta específica =========
#[command]
fn get_loteminimo_by_partnumber(part_number: i64) -> Result<Option<i64>, String> {
    let conn = get_db_connection()?;

    let mut stmt = conn
        .prepare("SELECT LoteMinimo FROM LoteMinimo WHERE PartNumber = ?1")
        .map_err(|e| e.to_string())?;

    let lote_minimo = stmt
        .query_row([part_number], |row| row.get(0))
        .optional() // retorna Ok(None) se não encontrar nenhum
        .map_err(|e| e.to_string())?;

    Ok(lote_minimo)
}
// =======================================================================


// Função booleana de comparação quantidade atual = quantidade minima ====
#[derive(Debug, serde::Serialize)]
struct ComparacaoItem {
    part_number: i64,
    qtd: i32,
    loteminimo: i64,
    status: bool,
}
#[command]
fn get_comparacao_lotes() -> Result<Vec<ComparacaoItem>, String> {
    let conn = get_db_connection()?;

    // Pega dados da tabela Formacao
    let mut formacao_stmt = conn.prepare("SELECT PartNumber, Qtd FROM Formacao").map_err(|e| e.to_string())?;
    let formacao_iter = formacao_stmt.query_map([], |row| {
        Ok((row.get::<_, i64>(0)?, row.get::<_, i32>(1)?))
    }).map_err(|e| e.to_string())?;

    let mut formacao_map = std::collections::HashMap::new();
    for row in formacao_iter {
        let (part_number, qtd) = row.map_err(|e| e.to_string())?;
        formacao_map.insert(part_number, qtd);
    }

    // Pega dados da tabela LoteMinimo
    let mut lote_stmt = conn.prepare("SELECT PartNumber, LoteMinimo FROM LoteMinimo").map_err(|e| e.to_string())?;
    let lote_iter = lote_stmt.query_map([], |row| {
        Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?))
    }).map_err(|e| e.to_string())?;

    let mut result = Vec::new();

    for row in lote_iter {
        let (part_number, loteminimo) = row.map_err(|e| e.to_string())?;
        if let Some(qtd) = formacao_map.get(&part_number) {
            result.push(ComparacaoItem {
                part_number,
                qtd: *qtd,
                loteminimo,
                status: *qtd as i64 >= loteminimo,
            });
        }
    }
    
    Ok(result)
}
// =======================================================================


// Função que retorna itens da tabela Ordens =============================
#[derive(serde::Serialize)]
struct OrdemEntry {
    part_number: i64,
    saporder_number: i64,
    qtd: i32,
    data_abertura: String,
    data_modificacao: String,
    status: String
}
#[command]
fn get_ordens() -> Result<Vec<OrdemEntry>, String> {
    let conn = get_db_connection()?;
    let mut stmt = conn
        .prepare("SELECT PartNumber, SapOrderNumber, Qtd, DataAbertura, DataModificacao, Status FROM Ordens")
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map([], |row| {
            let part_number: i64 = row.get(0)?;
            let saporder_number: i64 = row.get(1)?;
            let qtd: i32 = row.get(2)?;
            let data_abertura_str: String = row.get(3)?;
            let data_mod_str: String = row.get(4)?;
            let status: String = row.get(5)?;

            Ok(OrdemEntry {
                part_number,
                saporder_number,
                qtd,
                data_abertura: data_abertura_str,
                data_modificacao: data_mod_str,
                status,
            })
        })
        .map_err(|e| e.to_string())?;

    let mut result = Vec::new();
    for row in rows {
        result.push(row.map_err(|e| e.to_string())?);
    }

    Ok(result)
}
// =======================================================================


// Função para puxar todas as ordens e todos os tipos de movimentação ====
#[command]
async fn get_ordens_completo() -> Result<Vec<OrdemEntry>, String> {
    // Configurar a conexão
    let mut config = Config::new();
    config.host("10.21.71.70");
    config.port(1433);
    config.database("TOOLMANAGEMENT");
    config.authentication(AuthMethod::sql_server("toolmgnt.50014291.CtP_TEF1.read", "2mFag0_-(A5A"));
    config.trust_cert();
    config.encryption(tiberius::EncryptionLevel::NotSupported);

    // Estabelecer conexão TCP e compatibilizar
    let tcp = TcpStream::connect(config.get_addr())
        .await
        .map_err(|e| format!("Erro TCP: {}", e))?
        .compat();

    let mut client = Client::connect(config, tcp)
        .await
        .map_err(|e| format!("Erro de conexão com SQL Server: {}", e))?;

    let query = format!("
        WITH filtro_data AS (
            SELECT 
                Tool,
                SapOrderNumber,
                Workstation,
                Description,
                QuantityInOrder,
                Date,
                ROW_NUMBER() OVER (PARTITION BY SapOrderNumber ORDER BY Date ASC) as linha
            FROM vw_RelatorioRastreabilidade
            WHERE Date >= DATEADD(DAY, -20, GETDATE())
        ),
        y as (
            select distinct 
                NroOrdemSAP,
                Processo 
            from vw_TurnOverManagementOrders 
            where Processo = 'Afiação'
        ),
        primeira_linha AS (
            SELECT 
                SapOrderNumber,
                MAX(Workstation) as Workstation
            FROM filtro_data
            WHERE linha = 1
            GROUP BY SapOrderNumber
        ),
        processado AS (
            SELECT 
                f.Tool,
                f.SapOrderNumber,
                CASE
                    WHEN f.Date = MIN(f.Date) OVER (PARTITION BY f.SapOrderNumber) 
                         AND (f.Description LIKE 'Abriu%' OR f.Description LIKE 'Dividiu%') 
                    THEN f.QuantityInOrder
                    WHEN f.Description LIKE 'Removeu%' OR f.Description LIKE 'Refugou%' 
                    THEN CAST(SUBSTRING(f.Description, PATINDEX('%[0-9]%', f.Description),
                              PATINDEX('%[^0-9]%', STUFF(f.Description, 1, PATINDEX('%[0-9]%', f.Description) - 1, '')) - 1) AS INT)
                    WHEN f.Description LIKE '%perca%' 
                    THEN CAST(SUBSTRING(f.Description, CHARINDEX('perca de', f.Description) + 9,
                              CHARINDEX('ferramentas.', f.Description) - CHARINDEX('perca de', f.Description) - 9) AS INT)
                END as QTD,
                f.Description,
                p.Workstation,
                f.Date
            FROM filtro_data f
            INNER JOIN y ON y.NroOrdemSap = f.SapOrderNumber
            INNER JOIN primeira_linha p ON f.SapOrderNumber = p.SapOrderNumber
        )
        SELECT 
            Tool as part_number,
            SapOrderNumber as saporder_number,
            QTD as qtd,
            Date as data_abertura,
            Date as data_modificacao,
            CONCAT(COALESCE(Workstation, 'Formação ToolManagement'), ' - ', Description) as status
        FROM processado 
        WHERE QTD IS NOT NULL 
        ORDER BY Date DESC
    ");

    let mut stream = client
        .query(query, &[])
        .await
        .map_err(|e| format!("Erro na query: {}", e))?;

    let mut resultados = Vec::new();

    while let Some(item) = stream.try_next().await.map_err(|e| format!("Erro no stream: {}", e))? {
        match item {
            QueryItem::Row(row) => {
                // Extrair valores da row
                let part_number_str: String = row.get::<&str, _>(0).unwrap_or("0").to_string();
                let part_number: i64 = part_number_str.parse::<i64>().unwrap_or(0);
                
                let saporder_number_str: String = row.get::<&str, _>(1).unwrap_or("0").to_string();
                let saporder_number: i64 = saporder_number_str.parse::<i64>().unwrap_or(0);

                let qtd: i32 = row.get::<i32, _>(2).unwrap_or(0);

                let naive_abertura: Option<NaiveDateTime> = row.get(3);
                let data_abertura = naive_abertura
                    .map(|d| d.format("%Y-%m-%d %H:%M:%S").to_string())
                    .unwrap_or_else(|| "1970-01-01 00:00:00".to_string());  
                
                let naive_modificacao: Option<NaiveDateTime> = row.get(4);
                let data_modificacao = naive_modificacao
                    .map(|d| d.format("%Y-%m-%d %H:%M:%S").to_string())
                    .unwrap_or_else(|| "1970-01-01 00:00:00".to_string()); 

                let status: String = row.get::<&str, _>(5).unwrap_or("").to_string();

                resultados.push(OrdemEntry {
                    part_number,
                    saporder_number,
                    qtd,
                    data_abertura,
                    data_modificacao,
                    status,
                });
            },
            QueryItem::Metadata(_) => {
                // Ignorar metadata
                continue;
            }
        }
    }

    Ok(resultados)
}
// =======================================================================


// Função que retorna os itens de 'Apontamentos' =========================
#[derive(serde::Serialize)]
struct ApontamentoEntry {
    part_number: i64,
    qtd: i32,
    data: String
}
#[command]
fn get_apontamentos() -> Result<Vec<ApontamentoEntry>, String> {
    let conn = get_db_connection()?;
    let mut stmt = conn
        .prepare("SELECT PartNumber, Qtd, Data FROM Apontamentos")
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map([], |row| {
            let part_number: i64 = row.get(0)?;
            let qtd: i32 = row.get(1)?;
            let data_str: String = row.get(2)?;

            Ok(ApontamentoEntry {
                part_number,
                qtd,
                data: data_str,
            })
        })
        .map_err(|e| e.to_string())?;

    let mut result = Vec::new();
    for row in rows {
        result.push(row.map_err(|e| e.to_string())?);
    }

    Ok(result)
}
// =======================================================================


// Função que retorna os itens de 'Refugos' ==============================
#[derive(serde::Serialize)]
struct RefugoEntry {
    part_number: i64,
    qtd: i32,
    data: String
}
#[command]
fn get_refugos() -> Result<Vec<RefugoEntry>, String> {
    let conn = get_db_connection()?;
    let mut stmt = conn
        .prepare("SELECT PartNumber, Qtd, Data FROM Refugos")
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map([], |row| {
            let part_number: i64 = row.get(0)?;
            let qtd: i32 = row.get(1)?;
            let data_str: String = row.get(2)?;

            Ok(RefugoEntry {
                part_number,
                qtd,
                data: data_str,
            })
        })
        .map_err(|e| e.to_string())?;

    let mut result = Vec::new();
    for row in rows {
        result.push(row.map_err(|e| e.to_string())?);
    }

    Ok(result)
}
// =======================================================================


// Função que abre o excel ===============================================
#[command]
fn abrir_excel(caminho: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::process::Command;

        let status = Command::new("cmd")
            .args(["/C", "start", "", &caminho])
            .status()
            .map_err(|e| format!("Erro ao tentar abrir o Excel: {}", e))?;

        if status.success() {
            Ok(())
        } else {
            Err("Falha ao abrir o arquivo no Excel".to_string())
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        Err("Esta função só está implementada para Windows.".to_string())
    }
}
// =======================================================================


// Função de correção de formação de lote ================================
#[command]
fn corrigir_qtd(part_number: i64, nova_qtd: i32) -> Result<String, String> {
    if part_number <= 0 || nova_qtd < 0 {
        return Err("❌ PartNumber inválido ou quantidade negativa.".into());
    }

    let mut conn = get_db_connection()?;
    let now = Local::now().format("%Y-%m-%d %H:%M:%S").to_string();

    let tx = conn.transaction().map_err(|e| e.to_string())?;

    // 1. Insere na tabela Correcao
    tx.execute(
        "INSERT INTO Correcao (PartNumber, Qtd, Data) VALUES (?1, ?2, ?3)",
        params![part_number, nova_qtd, now],
    ).map_err(|e| e.to_string())?;

    // 2. Atualiza a Qtd e a data na tabela Formacao
    let affected = tx.execute(
        "UPDATE Formacao SET Qtd = ?1, UltimaAtualizacao = ?2 WHERE PartNumber = ?3",
        params![nova_qtd, now, part_number],
    ).map_err(|e| e.to_string())?;

    if affected == 0 {
        return Err("❌ PartNumber não encontrado na tabela Formacao.".into());
    }

    // 3. Atualiza status das ocorrências pendentes para 'Corrigida'
    tx.execute(
        "UPDATE Ocorrencias SET Status = 'Corrigida' WHERE PartNumber = ?1 AND Status = 'Pendente'",
        params![part_number],
    ).map_err(|e| format!("Erro ao atualizar ocorrências: {}", e))?;

    tx.commit().map_err(|e| e.to_string())?;

    Ok(format!("✅ Quantidade do PN {} corrigida para {}", part_number, nova_qtd))
}
// =======================================================================


// Função que retorna refugos do dia atual em formato CSV ================
fn get_refugos_hoje_csv() -> Result<String, String> {
    let conn = get_db_connection()?;
    let hoje = Local::now().format("%Y-%m-%d").to_string();
    
    // Query para pegar apenas os refugos de hoje
    let mut stmt = conn
        .prepare("SELECT PartNumber, Qtd, Data FROM Refugos WHERE DATE(Data) = ?1 ORDER BY Data DESC")
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map([hoje], |row| {
            let part_number: i64 = row.get(0)?;
            let qtd: i32 = row.get(1)?;
            let data_str: String = row.get(2)?;

            let parsed_date = NaiveDateTime::parse_from_str(&data_str, "%Y-%m-%d %H:%M:%S")
                .map_err(|e| rusqlite::Error::FromSqlConversionFailure(2, rusqlite::types::Type::Text, Box::new(e)))?;

            let formatted_date = parsed_date.format("%d/%m/%Y %H:%M").to_string();

            Ok((part_number, qtd, formatted_date))
        })
        .map_err(|e| e.to_string())?;

    // Constrói o CSV
    let mut csv_content = String::from("PartNumber,Quantidade,Data\n");
    
    for row in rows {
        let (part_number, qtd, data) = row.map_err(|e| e.to_string())?;
        csv_content.push_str(&format!("{},{},{}\n", part_number, qtd, data));
    }

    // Se não houver refugos hoje, retorna CSV apenas com cabeçalho
    if csv_content.lines().count() == 1 {
        csv_content.push_str(&format!("# Nenhum refugo registrado em {}\n", Local::now().format("%d/%m/%Y")));
    }

    Ok(csv_content)
}
// =======================================================================


// Função que cria o arquivo CSV e abre email com anexo automaticamente ==
#[command]
fn enviar_email_refugos() -> Result<String, String> {
    // 1. Gera o conteúdo CSV
    let csv_content = get_refugos_hoje_csv()?;

    // 2. Gera o nome do arquivo com a data de hoje
    let data_hoje = Local::now().format("%Y-%m-%d").to_string();
    let nome_arquivo = format!("refugos_{}.csv", data_hoje);

    // 3. Caminho para salvar o CSV no diretório temporário
    let mut caminho_arquivo = env::temp_dir();
    caminho_arquivo.push(&nome_arquivo);

    // 4. Escreve o conteúdo no arquivo
    let mut file = File::create(&caminho_arquivo)
        .map_err(|e| format!("Erro ao criar o arquivo CSV: {}", e))?;
    file.write_all(csv_content.as_bytes())
        .map_err(|e| format!("Erro ao escrever no arquivo CSV: {}", e))?;

    // 5. Caminho para o executável (corrigido)
    let caminho_exe = if cfg!(debug_assertions) {
        // Em desenvolvimento, o executável do Tauri está em src-tauri/target/debug/
        // mas queremos o email.exe que está em src-tauri/binaries/
        let exe_dir = std::env::current_exe()
            .map_err(|e| format!("Erro ao obter diretório do executável: {}", e))?
            .parent()
            .ok_or("Não foi possível obter o diretório do executável")?
            .parent() // Sobe mais um nível para sair de debug/
            .ok_or("Não foi possível obter o diretório pai")?
            .parent() // Sobe mais um nível para sair de target/
            .ok_or("Não foi possível obter o diretório raiz")?
            .to_path_buf();
        
        exe_dir.join("binaries").join("email.exe")
    } else {
        // Em produção, procura junto ao executável principal
        let exe_dir = std::env::current_exe()
            .map_err(|e| format!("Erro ao obter diretório do executável: {}", e))?
            .parent()
            .ok_or("Não foi possível obter o diretório do executável")?
            .to_path_buf();
        
        exe_dir.join("email.exe")
    };

    if !caminho_exe.exists() {
        return Err(format!("Executável de envio de e-mail não encontrado em: {}", caminho_exe.display()));
    }

    // 6. Destinatário fixo ou pode ser passado como parâmetro
    let destinatario = "Cleverson.Veiga@br.bosch.com";

    // 7. Executa o EXE com argumentos: destinatário e caminho do CSV
    Command::new(&caminho_exe)
        .arg(destinatario)
        .arg(&caminho_arquivo)
        .spawn()
        .map_err(|e| format!("Erro ao executar o EXE: {}", e))?;

    Ok(format!("E-mail aberto com o arquivo anexado: {}", nome_arquivo))
}
// =======================================================================


// Função que retorna as ferramentas em afiação ==========================
#[derive(serde::Serialize)]
struct FerramentasEmAfiacaoEntry {
    part_number: i64,
    qtd: i32,
    tipo: String,
    qtd_ordens: i32,
    data_abertura_mais_antiga: String
}
#[command]
async fn get_ferramentas_em_afiacao() -> Result<Vec<FerramentasEmAfiacaoEntry>, String> {

    let mut config = Config::new();
    config.host("10.21.71.70");
    config.port(1433);
    config.database("TOOLMANAGEMENT");
    config.authentication(AuthMethod::sql_server("toolmgnt.50014291.CtP_TEF1.read", "2mFag0_-(A5A"));
    config.trust_cert();
    config.encryption(tiberius::EncryptionLevel::NotSupported);

    // Estabelecer conexão TCP e compatibilizar
    let tcp = TcpStream::connect(config.get_addr())
        .await
        .map_err(|e| format!("Erro TCP: {}", e))?
        .compat();

    let mut client = Client::connect(config, tcp)
        .await
        .map_err(|e| format!("Erro de conexão com SQL Server: {}", e))?;

    let query = format!("
        WITH TiposDeOrdem AS (
            SELECT
                SapOrderNumber,
                -- Classifique o tipo baseado apenas na estação de trabalho mais recente por ordem
                CASE 
                    WHEN Workstation LIKE 'Ret%' THEN 'Retífica'
                    WHEN Description LIKE '%fornecedor.' THEN 'Retorno Balzers'
                    WHEN Description LIKE '%cobertura' THEN 'Ida Balzers'
                    ELSE NULL
                END AS tipo
            FROM (
                -- Encontre a entrada mais recente para cada SapOrderNumber usando ROW_NUMBER()
                SELECT
                    SapOrderNumber,
                    Workstation,
                    Description,
                    ROW_NUMBER() OVER(PARTITION BY SapOrderNumber ORDER BY Date DESC) AS rn
                FROM 
                    vw_RelatorioRastreabilidade
                WHERE 
                    Date >= '2025-01-01'
            ) AS SubqueryComRank
            WHERE 
                -- Filtre para obter apenas a linha mais recente (a #1) para cada ordem
                rn = 1
        )
        -- Consulta principal, agora muito mais simples e rápida
        SELECT 
            t1.Ferramenta,
            SUM(t1.Quantidade) AS Qtd,
            -- A lógica para definir o tipo permanece a mesma
            ISNULL(t2.tipo, 'Afiação') AS Tipo,
            -- Conte as ordens distintas dentro de cada grupo
            COUNT(DISTINCT t1.NroOrdemSAP) AS ordens,
            -- Data de abertura mais antiga
            MIN(t1.DataAbertura) AS DataAberturaMaisAntiga
        FROM 
            vw_TurnoverManagementOrders t1
        LEFT JOIN 
            TiposDeOrdem t2 ON t1.NroOrdemSAP = t2.SapOrderNumber
        WHERE 
            t1.Processo = 'Afiação'
            AND t1.Status = 'Aberta'
            AND t1.DataAbertura >= '2025-07-28'
        GROUP BY 
            t1.Ferramenta,
            ISNULL(t2.tipo, 'Afiação') -- Agrupe pela mesma expressão usada no SELECT
        ORDER BY 
            t1.Ferramenta ASC;
    ");

    let mut stream = client
        .query(query, &[])
        .await
        .map_err(|e| format!("Erro na query: {}", e))?;

    let mut resultados = Vec::new();

    while let Some(item) = stream.try_next().await.map_err(|e| format!("Erro no stream: {}", e))? {
        match item {
            QueryItem::Row(row) => {
                // Extrair valores da row
                let part_number_str: String = row.get::<&str, _>(0).unwrap_or("0").to_string();
                let part_number: i64 = part_number_str.parse::<i64>().unwrap_or(0);

                let qtd: i32 = row.get::<i32, _>(1).unwrap_or(0);

                let tipo: String = row.get::<&str, _>(2).unwrap_or("null").to_string();

                let qtd_ordens: i32 = row.get::<i32, _>(3).unwrap_or(0);

                let naive_abertura: Option<NaiveDateTime> = row.get(4);
                let data_abertura_mais_antiga = naive_abertura
                    .map(|d| d.format("%Y-%m-%d %H:%M:%S").to_string())
                    .unwrap_or_else(|| "1970-01-01 00:00:00".to_string());

                resultados.push(FerramentasEmAfiacaoEntry {
                    part_number,
                    qtd,
                    tipo,
                    qtd_ordens,
                    data_abertura_mais_antiga
                });
            },
            QueryItem::Metadata(_) => {
                // Ignorar metadata
                continue;
            }
        }
    }

    Ok(resultados)
}
// =======================================================================


// Função para salvar o horário da última atualização ====================
#[command]
fn salvar_horario_ultima_atualizacao() -> Result<String, String> {
    let mut conn = get_db_connection()?;
    let now = Local::now();
    let data = now.format("%Y-%m-%d").to_string();
    let horario = now.format("%H:%M").to_string();

    let tx = conn.transaction().map_err(|e| e.to_string())?;

    // Limpa registros antigos (manter apenas o mais recente)
    tx.execute("DELETE FROM UltimaAtualizacao", [])
        .map_err(|e| e.to_string())?;

    // Insere o novo horário
    tx.execute(
        "INSERT INTO UltimaAtualizacao (Data, Horario) VALUES (?1, ?2)",
        params![data, horario],
    ).map_err(|e| e.to_string())?;

    tx.commit().map_err(|e| e.to_string())?;

    Ok(format!("✅ Horário salvo: {} {}", data, horario))
}
// =======================================================================


// Função para buscar o horário da última atualização ====================
#[command]
fn obter_horario_ultima_atualizacao() -> Result<Option<String>, String> {
    let conn = get_db_connection()?;

    let mut stmt = conn.prepare("SELECT Horario FROM UltimaAtualizacao ORDER BY ROWID DESC LIMIT 1")
        .map_err(|e| e.to_string())?;

    let mut rows = stmt.query_map([], |row| {
        Ok(row.get::<_, String>(0)?)
    }).map_err(|e| e.to_string())?;

    match rows.next() {
        Some(Ok(horario)) => Ok(Some(horario)),
        Some(Err(e)) => Err(e.to_string()),
        None => Ok(None), // Nenhum registro encontrado
    }
}
// =======================================================================


// Função para pegar as ferramentas que são runners ======================
#[derive(serde::Serialize)]
struct FerramentasRunners {
    part_number: i64,
    runner: String,
}
async fn get_ferramentas_runners() -> Result<Vec<FerramentasRunners>, String> {

    let mut config = Config::new();
    config.host("10.21.71.70");
    config.port(1433);
    config.database("TOOLMANAGEMENT");
    config.authentication(AuthMethod::sql_server("toolmgnt.50014291.CtP_TEF1.read", "2mFag0_-(A5A"));
    config.trust_cert();
    config.encryption(tiberius::EncryptionLevel::NotSupported);

    // Estabelecer conexão TCP e compatibilizar
    let tcp = TcpStream::connect(config.get_addr())
        .await
        .map_err(|e| format!("Erro TCP: {}", e))?
        .compat();

    let mut client = Client::connect(config, tcp)
        .await
        .map_err(|e| format!("Erro de conexão com SQL Server: {}", e))?;

    let query = format!("
        with sumByTool as(
            select tool, sum(ToolsByMonth) as consumo
            from vw_AfiacoesToolByMonth
            where year(DataRegistro) = YEAR(getdate())
        group by tool
        ), calcPareto as(
        select 
            tool,
            (SUM(consumo) OVER (ORDER BY consumo DESC)*100/sum(consumo) over ()) as pareto
            from sumByTool
            where tool in(
        SELECT distinct Partnumber FROM vw_RegisterSharpening where type = 'Afiação')
        )
        select 
            tool,
            tipo = 'runner'
        from calcPareto where pareto < 71
    ");

    let mut stream = client
        .query(query, &[])
        .await
        .map_err(|e| format!("Erro na query: {}", e))?;

    let mut resultados = Vec::new();

    while let Some(item) = stream.try_next().await.map_err(|e| format!("Erro no stream: {}", e))? {
        match item {
            QueryItem::Row(row) => {
                // Extrair valores da row
                let part_number_str: String = row.get::<&str, _>(0).unwrap_or("0").to_string();
                let part_number: i64 = part_number_str.parse::<i64>().unwrap_or(0);

                let runner: String = row.get::<&str, _>(1).unwrap_or("0").to_string();

                resultados.push(FerramentasRunners {
                    part_number,
                    runner
                });
            },
            QueryItem::Metadata(_) => {
                // Ignorar metadata
                continue;
            }
        }
    }

    Ok(resultados)
}
// =======================================================================


// Função para fazer a atualização das ferramentas runners ===============
#[command]
async fn atualizar_runners(ano: i32) -> Result<Vec<FerramentasRunners>, String> {
    let mut conn = get_db_connection()?;

    // 1. Verificar se o ano já foi atualizado
    let ano_salvo: Option<i32> = conn
        .query_row(
            "SELECT Ano FROM UltimaAtualizacaoRunners ORDER BY ROWID DESC LIMIT 1",
            [],
            |row| row.get(0)
        )
        .optional()
        .map_err(|e| format!("Erro ao consultar ano: {}", e))?;

    // 2. Se o ano é o mesmo, não precisa atualizar
    if let Some(ano_db) = ano_salvo {
        if ano_db == ano {
            println!("Ano {} já atualizado, pulando atualização das runners", ano);
            
            // Retornar dados existentes da tabela Runners
            let mut stmt = conn.prepare("SELECT PartNumber, Runner FROM Runners")
                .map_err(|e| format!("Erro ao consultar runners: {}", e))?;

            let runners_iter = stmt.query_map([], |row| {
                Ok(FerramentasRunners {
                    part_number: row.get(0)?,
                    runner: row.get(1)?,
                })
            }).map_err(|e| format!("Erro ao mapear runners: {}", e))?;

            let mut runners = Vec::new();
            for runner in runners_iter {
                runners.push(runner.map_err(|e| format!("Erro ao processar runner: {}", e))?);
            }

            return Ok(runners);
        }
    }

    // 3. Ano diferente ou primeira execução - buscar dados atualizados
    println!("Atualizando runners para o ano {}", ano);
    
    let novas_runners = get_ferramentas_runners().await
        .map_err(|e| format!("Erro ao buscar ferramentas runners: {}", e))?;

    // 4. Iniciar transação para atualizar os dados
    let tx = conn.transaction().map_err(|e| format!("Erro ao iniciar transação: {}", e))?;

    // 5. Limpar tabela Runners
    tx.execute("DELETE FROM Runners", [])
        .map_err(|e| format!("Erro ao limpar tabela Runners: {}", e))?;

    // 6. Inserir novos dados usando prepared statement dentro da transação
    {
        let mut stmt = tx.prepare("INSERT INTO Runners (PartNumber, Runner) VALUES (?1, ?2)")
            .map_err(|e| format!("Erro ao preparar insert: {}", e))?;
        
        for runner in &novas_runners {
            stmt.execute(params![runner.part_number, runner.runner])
                .map_err(|e| format!("Erro ao inserir runner {}: {}", runner.part_number, e))?;
        }
    } // stmt é dropado aqui

    // 7. Atualizar/inserir o ano na tabela UltimaAtualizacaoRunners
    tx.execute("DELETE FROM UltimaAtualizacaoRunners", [])
        .map_err(|e| format!("Erro ao limpar tabela UltimaAtualizacaoRunners: {}", e))?;

    tx.execute(
        "INSERT INTO UltimaAtualizacaoRunners (Ano) VALUES (?1)",
        params![ano],
    ).map_err(|e| format!("Erro ao salvar ano: {}", e))?;

    // 8. Commit da transação
    tx.commit().map_err(|e| format!("Erro ao finalizar transação: {}", e))?;

    println!("✅ Runners atualizadas com sucesso para o ano {}", ano);
    println!("Total de runners encontradas: {}", novas_runners.len());

    Ok(novas_runners)
}
// =======================================================================





// Função para buscar UltimaAtualizacao de um PartNumber específico ======
fn get_ultima_atualizacao_formacao(part_number: i64) -> Result<String, String> {
    let conn = get_db_connection()?;
    let mut stmt = conn
        .prepare("SELECT UltimaAtualizacao FROM Formacao WHERE PartNumber = ?")
        .map_err(|e| e.to_string())?;
    
    let ultima_atualizacao: String = stmt
        .query_row([part_number], |row| row.get(0))
        .map_err(|e| e.to_string())?;
    
    // Converter para o formato usado nas outras funções
    let parsed_date = NaiveDateTime::parse_from_str(&ultima_atualizacao, "%Y-%m-%d %H:%M:%S")
        .map_err(|e| format!("Erro ao parsear data: {}", e))?;
    
    Ok(parsed_date.format("%Y-%m-%d %H:%M:%S").to_string())
}
// =======================================================================


// Função para comparar datas no formato "dd/mm/yyyy - hh:mm" ============
fn comparar_datas_formatadas(data1: &str, data2: &str) -> bool {
    // Converter as datas para um formato comparável
    match (parsear_data_formatada(data1), parsear_data_formatada(data2)) {
        (Ok(d1), Ok(d2)) => d1 > d2,
        _ => false, // Em caso de erro, considerar como falso
    }
}
// =======================================================================


// Função para ordenar datas formatadas ==================================
fn comparar_datas_para_ordenacao(data1: &str, data2: &str) -> std::cmp::Ordering {
    match (parsear_data_formatada(data1), parsear_data_formatada(data2)) {
        (Ok(d1), Ok(d2)) => d1.cmp(&d2),
        _ => std::cmp::Ordering::Equal,
    }
}
// =======================================================================


// Função auxiliar para parsear data no formato "dd/mm/yyyy - hh:mm" =====
fn parsear_data_formatada(data: &str) -> Result<NaiveDateTime, chrono::format::ParseError> {
    NaiveDateTime::parse_from_str(data, "%Y-%m-%d %H:%M:%S")
}
// =======================================================================


// Função que gera ocorrência ============================================
fn criar_ocorrencia(part_number: i64,sap_order_number: i64,data: &str,status: &str, ordem_status: &str) -> Result<(), String> {
    let conn = get_db_connection()?;
    
    conn.execute(
        "INSERT OR IGNORE INTO Ocorrencias (PartNumber, SapOrderNumber, Data, Status, OrdemStatus) 
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![part_number, sap_order_number, data, status, ordem_status],
    ).map_err(|e| format!("Erro ao criar ocorrência: {}", e))?;
    
    Ok(())
}
// =======================================================================


// Função para converter data do formato "dd/mm/yyyy - hh:mm" para "yyyy-mm-dd hh:mm:ss"
fn converter_data_para_banco(data_formatada: &str) -> Result<String, String> {
    let parsed_date = parsear_data_formatada(data_formatada)
    .map_err(|e| format!("Erro ao parsear data: {}", e))?;

    Ok(parsed_date.format("%Y-%m-%d %H:%M:%S").to_string())
}
// =======================================================================



// ||||||||||||||||||||||||||||||||||||||||||||| FUNÇÕES PARA DEFINIÇÃO DE PRIORIDADE |||||||||||||||||||||||||||||||||||||||||||||


// Função que pega a lista de produtos que estão em produção no mes atual=
#[derive(Debug, serde::Serialize)]
struct ProdutosQuery {
    material: String
}
async fn produtos_em_producao() -> Result<Vec<ProdutosQuery>, String>{
    // Configurar a conexão
    let mut config = Config::new();
    config.host("10.21.240.113");
    config.port(1433);
    config.database("PlanoIndustrial");
    config.authentication(AuthMethod::sql_server("PlanoIndustrialStage_50111862_CtP_TEF_11.read", "IUF_35GfdhjyteF11"));
    config.trust_cert();
    config.encryption(tiberius::EncryptionLevel::NotSupported);

    // Estabelecer conexão TCP e compatibilizar
    let tcp = TcpStream::connect(config.get_addr())
        .await
        .map_err(|e| format!("Erro TCP: {}", e))?
        .compat();

    let mut client = Client::connect(config, tcp)
        .await
        .map_err(|e| format!("Erro de conexão com SQL Server: {}", e))?;

    let query = format!("
        select distinct material from [ViewStockProductionVolumeToolManagement]
        where DataRegistro = DATEFROMPARTS(year(getdate()),month(getdate()),1)
        and Valor > 0
    ");

    // Executar a query
    let mut stream = client
        .query(query, &[])
        .await
        .map_err(|e| format!("Erro na query: {}", e))?;

    let mut resultados = Vec::new();

    // Processar o stream item por item
    while let Some(item) = stream.try_next().await.map_err(|e| format!("Erro no stream: {}", e))? {
        match item {
            QueryItem::Row(row) => {
                // Extrair valores da row
                let material: String = row.get::<&str, _>(0).unwrap_or("").to_string();
            
                resultados.push(ProdutosQuery {
                    material
                });
            },
            QueryItem::Metadata(_) => {
                // Ignorar metadata
                continue;
            }
        }
    }

    Ok(resultados)
}
// =======================================================================


// Função que pega a lista de ferramentas por produto ====================
#[derive(Debug, serde::Serialize)]
struct FerramentasProdutoQuery {
    tool: String,
    material: String
}
async fn ferramentas_por_produto() -> Result<Vec<FerramentasProdutoQuery>, String>{
     // Configurar a conexão
    let mut config = Config::new();
    config.host("10.21.71.70");
    config.port(1433);
    config.database("TOOLMANAGEMENT");
    config.authentication(AuthMethod::sql_server("toolmgnt.50014291.CtP_TEF1.read", "2mFag0_-(A5A"));
    config.trust_cert();
    config.encryption(tiberius::EncryptionLevel::NotSupported);

    // Estabelecer conexão TCP e compatibilizar
    let tcp = TcpStream::connect(config.get_addr())
        .await
        .map_err(|e| format!("Erro TCP: {}", e))?
        .compat();

    let mut client = Client::connect(config, tcp)
        .await
        .map_err(|e| format!("Erro de conexão com SQL Server: {}", e))?;

    let query = format!("
      select distinct Tool,Part from vw_ToolLifespan
    ");

    // Executar a query
    let mut stream = client
        .query(query, &[])
        .await
        .map_err(|e| format!("Erro na query: {}", e))?;

    let mut resultados = Vec::new();

    // Processar o stream item por item
    while let Some(item) = stream.try_next().await.map_err(|e| format!("Erro no stream: {}", e))? {
        match item {
            QueryItem::Row(row) => {
                // Extrair valores da row
                let tool: String = row.get::<&str, _>(0).unwrap_or("").to_string();
                let material: String = row.get::<&str, _>(1).unwrap_or("").to_string();
                
                resultados.push(FerramentasProdutoQuery {
                    tool,
                    material
                });
            },
            QueryItem::Metadata(_) => {
                // Ignorar metadata
                continue;
            }
        }
    }

    Ok(resultados)
}
// =======================================================================


// Função para comparar a lista de produtos em produção com a lista de ferramentas/produtos
#[derive(Debug, serde::Serialize)]
struct FerramentasComProducaoQuery {
    tool: String
}
async fn ferramentas_em_producao() -> Result<Vec<FerramentasComProducaoQuery>, String>{
    // Obter os produtos em produção
    let produtos = produtos_em_producao().await?;
    
    // Obter todas as ferramentas e os produtos que elas produzem
    let ferramentas = ferramentas_por_produto().await?;

    // Criar um HashSet com os materiais em produção para busca rápida
    let materiais_em_producao: HashSet<String> = produtos
        .into_iter()
        .map(|p| p.material)
        .collect();

    // Filtrar as ferramentas cujo material esteja em produção
    let mut ferramentas_usadas_set = HashSet::new();
    for f in ferramentas {
        if materiais_em_producao.contains(&f.material) {
            ferramentas_usadas_set.insert(f.tool);
        }
    }

    // Transformar o HashSet final em um Vec de structs para retorno
    let resultado = ferramentas_usadas_set
        .into_iter()
        .map(|tool| FerramentasComProducaoQuery { tool })
        .collect();

    Ok(resultado)
}
// =======================================================================


// Função que retorna a lista de ferramentas com Quebras ou Fim de Vida útil
#[derive(Debug, serde::Serialize)]
struct FerramentasQuebraVuQuery {
    tool: String,
}
async fn ferramentas_com_quebra_e_fimdevu() -> Result<Vec<FerramentasQuebraVuQuery>, String>{
     // Configurar a conexão
    let mut config = Config::new();
    config.host("10.21.71.70");
    config.port(1433);
    config.database("TOOLMANAGEMENT");
    config.authentication(AuthMethod::sql_server("toolmgnt.50014291.CtP_TEF1.read", "2mFag0_-(A5A"));
    config.trust_cert();
    config.encryption(tiberius::EncryptionLevel::NotSupported);

    // Estabelecer conexão TCP e compatibilizar
    let tcp = TcpStream::connect(config.get_addr())
        .await
        .map_err(|e| format!("Erro TCP: {}", e))?
        .compat();

    let mut client = Client::connect(config, tcp)
        .await
        .map_err(|e| format!("Erro de conexão com SQL Server: {}", e))?;

    let query = format!("
      select distinct PartNumber from vw_TurnoverManagement_Exchanges where ExchangeDate >= GETDATE() - 7 
        union
        select distinct PartNumber from vw_TurnoverManagementReduceTurnover where Data >= GETDATE() - 7
    ");

    // Executar a query
    let mut stream = client
        .query(query, &[])
        .await
        .map_err(|e| format!("Erro na query: {}", e))?;

    let mut resultados = Vec::new();

    // Processar o stream item por item
    while let Some(item) = stream.try_next().await.map_err(|e| format!("Erro no stream: {}", e))? {
        match item {
            QueryItem::Row(row) => {
                // Extrair valores da row
                let tool: String = row.get::<&str, _>(0).unwrap_or("").to_string();
                
                resultados.push(FerramentasQuebraVuQuery {
                    tool
                });
            },
            QueryItem::Metadata(_) => {
                // Ignorar metadata
                continue;
            }
        }
    }

    Ok(resultados)
}
// =======================================================================


// Função que retorna a lista de ferramentas e seu estoque, giro atual, giro mínimo, e a diferença do atual - mínimo
#[derive(Debug, serde::Serialize)]
struct GiroQuery {
    tool: String,
    stock_balance: i32,
    minimum_turnover: i32,
    current_turnover: i32,
    turnover_balance: i32,
}
async fn giro_das_ferramentas(part_numbers: &[i64]) -> Result<Vec<GiroQuery>, String> {
    // Evita query vazia
    if part_numbers.is_empty() {
        return Ok(Vec::new());
    }

    // Transforma os part_numbers em string formatada para SQL
    let in_clause: String = part_numbers
        .iter()
        .map(|p| format!("'{}'", p))
        .collect::<Vec<_>>()
        .join(",");

    let query = format!(
        "
        SELECT 
            Tool,
            AVG(StockBalance) AS StockBalance,
            SUM(MinimumTurnover) AS MinimumTurnover,
            SUM(CurrentTurnover) AS CurrentTurnover,
            SUM(TurnoverBalance) AS TurnoverBalance
        FROM (
            SELECT 
                Tool,
                CostCenter,
                MAX(StockBalance) AS StockBalance,
                MAX(MinimumTurnover) AS MinimumTurnover,
                MAX(CurrentTurnover) AS CurrentTurnover,
                MAX(TurnoverBalance) AS TurnoverBalance
            FROM vw_StepFinalTurnoverCalculationFinal
            WHERE Tool IN ({})
            GROUP BY Tool, CostCenter
        ) AS Unicos
        GROUP BY Tool
        ", in_clause
    );

    let mut config = Config::new();
    config.host("10.21.71.70");
    config.port(1433);
    config.database("TOOLMANAGEMENT");
    config.authentication(AuthMethod::sql_server("toolmgnt.50014291.CtP_TEF1.read", "2mFag0_-(A5A"));
    config.trust_cert();
    config.encryption(tiberius::EncryptionLevel::NotSupported);

    let tcp = TcpStream::connect(config.get_addr()).await
        .map_err(|e| format!("Erro TCP: {}", e))?
        .compat();
    let mut client = Client::connect(config, tcp).await
        .map_err(|e| format!("Erro de conexão com SQL Server: {}", e))?;

    let mut result = Vec::new();

    let mut stream = client.query(&query, &[]).await
        .map_err(|e| format!("Erro na query: {}", e))?;

    while let Some(item) = stream.try_next().await.map_err(|e| format!("Erro no stream: {}", e))? {
        if let QueryItem::Row(row) = item {
            result.push(GiroQuery {
                tool: row.get::<&str, _>(0).unwrap_or("").to_string(),
                stock_balance: row.get::<i32, _>(1).unwrap_or(0),
                minimum_turnover: row.get::<i32, _>(2).unwrap_or(0),
                current_turnover: row.get::<i32, _>(3).unwrap_or(0),
                turnover_balance: row.get::<i32, _>(4).unwrap_or(0),
            });
        }
    }

    Ok(result)
}
// =======================================================================


// Função que retorna a quantidade de operações de afiação que a ferramenta faz
#[derive(Debug, serde::Serialize)]
struct AfiacaoQuery {
    tool: String,
    qtd_afiacoes: i32
}
async fn afiacao_das_ferramentas() -> Result<Vec<AfiacaoQuery>, String> {
    
    let query = format!(
        "
        select 
            PartNumber,
            count(distinct name) as QtdAfiações
        FROM vw_RegisterSharpening
        where Type = 'Afiação'
        group by PartNumber
        "
    );

    let mut config = Config::new();
    config.host("10.21.71.70");
    config.port(1433);
    config.database("TOOLMANAGEMENT");
    config.authentication(AuthMethod::sql_server("toolmanagementtableau", "toolmanagementtableaudev"));
    config.trust_cert();
    config.encryption(tiberius::EncryptionLevel::NotSupported);

    let tcp = TcpStream::connect(config.get_addr()).await
        .map_err(|e| format!("Erro TCP: {}", e))?
        .compat();
    let mut client = Client::connect(config, tcp).await
        .map_err(|e| format!("Erro de conexão com SQL Server: {}", e))?;

    let mut result = Vec::new();

    let mut stream = client.query(&query, &[]).await
        .map_err(|e| format!("Erro na query: {}", e))?;

    while let Some(item) = stream.try_next().await.map_err(|e| format!("Erro no stream: {}", e))? {
        if let QueryItem::Row(row) = item {
            result.push(AfiacaoQuery {
                tool: row.get::<&str, _>("PartNumber").unwrap_or("").to_string(),
                qtd_afiacoes: row.get("QtdAfiações").unwrap_or(0),
            });
        }
    }

    Ok(result)
}
// =======================================================================


// Função que retorna o consumo diário da ferramenta =====================
#[derive(Debug, serde::Serialize)]
struct ConsumoQuery {
    tool: String,
    consumo_diario: f64
}
async fn consumo_diario_das_ferramentas(part_numbers: &[i64]) -> Result<Vec<ConsumoQuery>, String> {
    if part_numbers.is_empty() {
        return Ok(Vec::new());
    }

    let in_clause: String = part_numbers
        .iter()
        .map(|p| format!("'{}'", p))
        .collect::<Vec<_>>()
        .join(",");

    let query = format!(
        "
        SELECT 
            Tool,
            CAST(SUM(ToolsByDay) AS VARCHAR) AS Consumo_diario
        FROM vw_Step6TurnoverCalculation 
        WHERE Tool IN ({})
        GROUP BY Tool
        ", in_clause
    );

    let mut config = Config::new();
    config.host("10.21.71.70");
    config.port(1433);
    config.database("TOOLMANAGEMENT");
    config.authentication(AuthMethod::sql_server("toolmgnt.50014291.CtP_TEF1.read", "2mFag0_-(A5A"));
    config.trust_cert();
    config.encryption(tiberius::EncryptionLevel::NotSupported);

    let tcp = TcpStream::connect(config.get_addr()).await
        .map_err(|e| format!("Erro TCP: {}", e))?
        .compat();
    let mut client = Client::connect(config, tcp).await
        .map_err(|e| format!("Erro de conexão com SQL Server: {}", e))?;

    let mut result = Vec::new();

    let mut stream = client.query(&query, &[]).await
        .map_err(|e| format!("Erro na query: {}", e))?;

    while let Some(item) = stream.try_next().await.map_err(|e| format!("Erro no stream: {}", e))? {
        if let QueryItem::Row(row) = item {
            let tool = row.get::<&str, _>("Tool").unwrap_or("").to_string();

            // ✅ Conversão segura de NUMERIC para f64
            let consumo_str: &str = row.get("Consumo_diario").unwrap_or("0.0");
            let consumo_diario: f64 = consumo_str.parse().unwrap_or(0.0);

            result.push(ConsumoQuery {
                tool,
                consumo_diario,
            });
        }
    }

    Ok(result)
}
// =======================================================================


// Função para atualizar LoteMinimoOriginal com valores do SQL Server ====
#[derive(Debug, serde::Serialize)]
struct LoteMinimoSqlServerQuery {
    tool: String,
    minimum_sharpening_lot: i64,
}

async fn buscar_lotes_minimos_sqlserver() -> Result<Vec<LoteMinimoSqlServerQuery>, String> {
    let mut config = Config::new();
    config.host("10.21.71.70");
    config.port(1433);
    config.database("TOOLMANAGEMENT");
    config.authentication(AuthMethod::sql_server("toolmgnt.50014291.CtP_TEF1.read", "2mFag0_-(A5A"));
    config.trust_cert();
    config.encryption(tiberius::EncryptionLevel::NotSupported);

    let tcp = TcpStream::connect(config.get_addr())
        .await
        .map_err(|e| format!("Erro TCP: {}", e))?
        .compat();

    let mut client = Client::connect(config, tcp)
        .await
        .map_err(|e| format!("Erro de conexão com SQL Server: {}", e))?;

    let query = "
        WITH RankedData AS (
            SELECT 
                Tool,
                Pdcl,
                CostCenter,
                MinimumTurnover,
                CurrentTurnover,
                TurnoverBalance,
                UpdSync,
                ROW_NUMBER() OVER (
                    PARTITION BY Tool, Pdcl, CostCenter 
                    ORDER BY UpdSync DESC
                ) AS rn
            FROM vw_TurnoverCalculationHistoric 
            WHERE MinimumTurnover > 0
        ),
        RankedSelections AS (
            SELECT 
                Tool,
                StockBalance,
                Pdcl,
                CostCenter,
                CurrentTurnover,
                PresetSafetyStock,
                MinimumSharpeningLot,
                ROW_NUMBER() OVER (
                    PARTITION BY Tool, Pdcl, CostCenter 
                    ORDER BY MinimumSharpeningLot desc
                ) AS rn_sel
            FROM vw_Step5TurnoverSelections
        )
        SELECT 
            s.Tool,
            SUM(s.MinimumSharpeningLot) as MinimumSharpeningLot
        FROM RankedSelections s
        INNER JOIN RankedData r 
            ON s.Tool = r.Tool 
            AND s.Pdcl = r.Pdcl 
            AND s.CostCenter = r.CostCenter
            AND r.rn = 1
        WHERE s.rn_sel = 1
        GROUP BY s.Tool
        ORDER BY s.Tool ASC
    ";

    let mut stream = client
        .query(query, &[])
        .await
        .map_err(|e| format!("Erro na query: {}", e))?;

    let mut resultados = Vec::new();

    while let Some(item) = stream.try_next().await.map_err(|e| format!("Erro no stream: {}", e))? {
        match item {
            QueryItem::Row(row) => {
                let tool: String = row.get::<&str, _>(0).unwrap_or("").to_string();
                let minimum_sharpening_lot: i64 = row.get::<i32, _>(1).unwrap_or(0) as i64;

                resultados.push(LoteMinimoSqlServerQuery {
                    tool,
                    minimum_sharpening_lot,
                });
            },
            QueryItem::Metadata(_) => {
                continue;
            }
        }
    }

    Ok(resultados)
}

async fn ajustar_lote_minimo_proximo_giro(giro_map: &HashMap<String, GiroQuery>) -> Result<String, String> {
    println!("Iniciando ajuste de lotes mínimos próximos ao giro mínimo...");
    
    let mut conn = get_db_connection()?;

    let mut stmt = conn.prepare(
        "SELECT PartNumber, LoteMinimo FROM LoteMinimoOriginal"
    ).map_err(|e| e.to_string())?;

    let lotes: Vec<(i64, i64)> = stmt.query_map([], |row| {
        Ok((row.get(0)?, row.get(1)?))
    })
    .map_err(|e| e.to_string())?
    .collect::<Result<Vec<_>, _>>()
    .map_err(|e| e.to_string())?;

    drop(stmt);

    // Agora pode iniciar a transaction
    let tx = conn.transaction().map_err(|e| e.to_string())?;
        
    let mut ajustados = 0;
    
    // Processar cada ferramenta
    for (part_number, lote_min_original) in lotes {
        let part_number_str = part_number.to_string();
        
        // Verificar se temos dados de giro mínimo para esta ferramenta
        if let Some(giro_data) = giro_map.get(&part_number_str) {
            let giro_min = giro_data.minimum_turnover;
            
            // Calcular a diferença
            let diferenca = (giro_min - lote_min_original as i32).abs();
            
            // Se a diferença for <= 6, ajustar
            if diferenca <= 6 {
                let novo_lote_min = giro_min - 6;
                
                // Se o resultado for <= 0, usar 0
                let novo_lote_min_final = if novo_lote_min <= 0 { 0 } else { novo_lote_min };
                
                // ✅ Atualizar apenas LoteMinimo — LoteMinimoOriginal permanece intacto (valor do SQL Server)
                tx.execute(
                    "UPDATE LoteMinimo SET LoteMinimo = ?1 WHERE PartNumber = ?2",
                    params![novo_lote_min_final, part_number],
                ).map_err(|e| format!("Erro ao atualizar PartNumber {}: {}", part_number, e))?;
                
                ajustados += 1;
                println!("✏️  PN {} ajustado: {} → {} (GiroMin: {}, Diff: {})", 
                         part_number, lote_min_original, novo_lote_min_final, giro_min, diferenca);
            } else {
                // Lógica para quando a diferença for maior que 6, lote minimo = lote min original - (giro min / 20) arredondado para baixo
                let novo_lote_min = lote_min_original - ((giro_min as i64) / 20);
                let novo_lote_min_final = if novo_lote_min <= 0 { 0 } else { novo_lote_min };

                // ✅ Atualizar apenas LoteMinimo — LoteMinimoOriginal permanece intacto (valor do SQL Server)
                tx.execute(
                    "UPDATE LoteMinimo SET LoteMinimo = ?1 WHERE PartNumber = ?2",
                    params![novo_lote_min_final, part_number],
                ).map_err(|e| format!("Erro ao atualizar PartNumber {}: {}", part_number, e))?;

                ajustados += 1;
                println!("✏️  PN {} ajustado: {} → {} (GiroMin: {}, Diff: {}) - Através da lógica de ajuste",
                         part_number, lote_min_original, novo_lote_min_final, giro_min, diferenca);
            }
        }
    }
    
    tx.commit().map_err(|e| e.to_string())?;
    
    println!("✅ {} lotes mínimos ajustados", ajustados);
    
    Ok(format!("✅ {} lotes ajustados", ajustados))
}

#[command]
async fn atualizar_loteminimo_original() -> Result<String, String> {
    use chrono::Local;
    
    println!("Buscando lotes mínimos do SQL Server...");
    let lotes_sqlserver = buscar_lotes_minimos_sqlserver().await?;
    
    let mut conn = get_db_connection()?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    let mut atualizados = 0;
    let mut inseridos = 0;
    let data_hora_atual = Local::now().format("%Y-%m-%d %H:%M:%S").to_string();

    for lote in lotes_sqlserver {
        let part_number: i64 = lote.tool.parse().unwrap_or(0);
        
        // Verifica se o PartNumber existe na tabela LoteMinimoOriginal
        let existe: i64 = tx.query_row(
            "SELECT COUNT(*) FROM LoteMinimoOriginal WHERE PartNumber = ?1",
            params![part_number],
            |row| row.get(0)
        ).map_err(|e| format!("Erro ao verificar existência: {}", e))?;

        if existe > 0 {
            // Atualiza apenas se existir
            tx.execute(
                "UPDATE LoteMinimoOriginal SET LoteMinimo = ?1 WHERE PartNumber = ?2",
                params![lote.minimum_sharpening_lot, part_number],
            ).map_err(|e| format!("Erro ao atualizar: {}", e))?;
            
            atualizados += 1;
        } else {
            // Insere nas quatro tabelas se não existir
            println!("➕ Inserindo nova ferramenta {} (LoteMin: {})", 
                     part_number, lote.minimum_sharpening_lot);
            
            // 1. Insere na tabela Ferramentas
            tx.execute(
                "INSERT INTO Ferramentas (PartNumber) VALUES (?1)",
                params![part_number],
            ).map_err(|e| format!("Erro ao inserir em Ferramentas: {}", e))?;
            
            // 2. Insere na tabela Formacao
            tx.execute(
                "INSERT INTO Formacao (PartNumber, Qtd, UltimaAtualizacao) VALUES (?1, 0, ?2)",
                params![part_number, data_hora_atual],
            ).map_err(|e| format!("Erro ao inserir em Formacao: {}", e))?;
            
            // 3. Insere na tabela LoteMinimo (com o valor do lote mínimo)
            tx.execute(
                "INSERT INTO LoteMinimo (PartNumber, LoteMinimo) VALUES (?1, ?2)",
                params![part_number, lote.minimum_sharpening_lot],
            ).map_err(|e| format!("Erro ao inserir em LoteMinimo: {}", e))?;
            
            // 4. Insere na tabela LoteMinimoOriginal (com o valor do lote mínimo)
            tx.execute(
                "INSERT INTO LoteMinimoOriginal (PartNumber, LoteMinimo) VALUES (?1, ?2)",
                params![part_number, lote.minimum_sharpening_lot],
            ).map_err(|e| format!("Erro ao inserir em LoteMinimoOriginal: {}", e))?;
            
            inseridos += 1;
        }
    }

    tx.commit().map_err(|e| e.to_string())?;

    println!("✅ {} ferramentas atualizadas", atualizados);
    println!("➕ {} ferramentas novas inseridas", inseridos);

    Ok(format!("✅ {} atualizados | ➕ {} inseridos", atualizados, inseridos))
}
// =======================================================================


// Função para salvar histórico de prioridades em CSV ==================
fn salvar_historico_prioridades_csv(
    prioridades: &[PiroridadesQuery],
    formacao: &[FormacaoEntry],
) -> Result<(), String> {
    use std::collections::HashMap as HMap;

    let data_hora = chrono::Local::now().format("%Y-%m-%d_%H-%M-%S").to_string();
    let nome_arquivo = format!("historico_prioridades_{}.csv", data_hora);

    let caminho = format!(
        "S:/TEC/Technical_Function/1.1.Process_Develop_Tools/03.Shared/02.Tooling_Center/01.Logistica/3. Ferramentas para Afiação/Lista Lotes de Afiação/Desenvolvimento/Database/Historico/{}",
        nome_arquivo
    );

    // Criar diretório se não existir
    let dir = std::path::Path::new(&caminho).parent().unwrap();
    std::fs::create_dir_all(dir)
        .map_err(|e| format!("Erro ao criar diretório de histórico: {}", e))?;

    // Montar mapa de formação para busca rápida
    let formacao_map: HMap<i64, &FormacaoEntry> = formacao
        .iter()
        .map(|f| (f.part_number, f))
        .collect();

    let mut csv = String::from(
        "DataHora,PartNumber,Prioridade,IndexPrioridade,LoteRecalculado,GiroMinimo,GiroAtual,LoteMinimo,LoteMinimoOriginal,QtdFormacao\n"
    );

    for p in prioridades {
        let part_number: i64 = p.tool.parse().unwrap_or(0);
        let (qtd, lote_min, lote_min_original) = if let Some(f) = formacao_map.get(&part_number) {
            (
                f.qtd,
                f.loteminimo.unwrap_or(0),
                f.loteminimo_original.unwrap_or(0),
            )
        } else {
            (0, 0, 0)
        };

        csv.push_str(&format!(
            "{},{},{},{},{},{},{},{},{},{}\n",
            chrono::Local::now().format("%Y-%m-%d %H:%M:%S"),
            p.tool,
            p.prioridade,
            p.index_prioridade,
            p.lote_recalculado,
            p.minimum_turnover,
            p.current_turnover,
            lote_min,
            lote_min_original,
            qtd,
        ));
    }

    std::fs::write(&caminho, csv)
        .map_err(|e| format!("Erro ao salvar CSV de histórico: {}", e))?;

    println!("✅ Histórico salvo em: {}", caminho);
    Ok(())
}
// =======================================================================


// Função de cálculo de prioridade =======================================
use std::collections::HashMap;
#[derive(Debug, serde::Serialize)]
struct PiroridadesQuery {
    tool: String,
    prioridade: String,
    index_prioridade: String,
    lote_recalculado: bool,
    minimum_turnover: i32,
    current_turnover: i32,
}
#[command]
async fn calculo_prioridade() -> Result<Vec<PiroridadesQuery>, String> {
    let inicio = Instant::now();
    println!("Início da execução: {:?}", chrono::Local::now());

    println!("Atualizando LoteMinimoOriginal...");
    atualizar_loteminimo_original().await?;

    println!("Carregando dados da formação...");
    let formacao = get_formacao()?;

    println!("Iterando os PN...");
    let part_numbers: Vec<i64> = formacao.iter().map(|f| f.part_number).collect();

    // ===== BUSCAR GIRO UMA ÚNICA VEZ =====
    println!("Carregando dados de giro (usado para ajuste e cálculo)...");
    let giro = giro_das_ferramentas(&part_numbers).await?;
    
    // Criar HashMap para busca O(1)
    let giro_map: HashMap<String, _> = giro
        .into_iter()
        .map(|g| (g.tool.clone(), g))
        .collect();

    // ✅ Ajustar lotes usando os dados de giro já carregados
    // ORDEM CORRETA:
    // 1. sub_lote_minimo: copia LoteMinimoOriginal (valor puro do SQL Server) → LoteMinimo
    // 2. ajustar_lote_minimo_proximo_giro: ajusta apenas LoteMinimo, sem tocar LoteMinimoOriginal
    println!("Substituindo valores de lote mínimo...");
    sub_lote_minimo().await?;

    println!("Ajustando lotes mínimos próximos ao giro mínimo...");
    ajustar_lote_minimo_proximo_giro(&giro_map).await?;

    // ===== CARREGAR DEMAIS DADOS =====
    println!("Carregando demais dados...");
    let (ferramentas_em_producao, ferramentas_com_quebra_e_fimdevu, afiacao, consumo, estoque_seg, lead_time) = tokio::join!(
        ferramentas_em_producao(),
        ferramentas_com_quebra_e_fimdevu(),
        afiacao_das_ferramentas(),
        consumo_diario_das_ferramentas(&part_numbers),
        get_estoque_seguranca(&part_numbers),
        get_lead_time(&part_numbers) 
    );

    let ferramentas_em_producao = ferramentas_em_producao?;
    let ferramentas_com_quebra_e_fimdevu = ferramentas_com_quebra_e_fimdevu?;
    let afiacao = afiacao?;
    let consumo = consumo?;
    let estoque_seg = estoque_seg?;
    let lead_time = lead_time?;

    // ===== Converter para HashMaps para busca O(1) =====
    let producao_set: std::collections::HashSet<String> = ferramentas_em_producao
        .iter()
        .map(|f| f.tool.clone())
        .collect();
    
    let quebra_fimvu_set: std::collections::HashSet<String> = ferramentas_com_quebra_e_fimdevu
        .iter()
        .map(|f| f.tool.clone())
        .collect();

    // ✅ giro_map já existe, não precisa recriar

    let afiacao_map: HashMap<String, _> = afiacao
        .into_iter()
        .map(|a| (a.tool.clone(), a))
        .collect();

    let consumo_map: HashMap<String, _> = consumo
        .into_iter()
        .map(|c| (c.tool.clone(), c))
        .collect();

    let estoque_seg_map: HashMap<String, _> = estoque_seg
        .into_iter()
        .map(|e| (e.tool.clone(), e))
        .collect();
        
    let lead_time_map: HashMap<String, _> = lead_time
        .into_iter()
        .map(|l| (l.tool.clone(), l))
        .collect();
        
    println!("Iniciando cálculo de prioridades...");
    
    // ===== Processar em paralelo =====
    use rayon::prelude::*;
    use std::sync::Mutex;
    
    let updates_mutex = Mutex::new(Vec::new());
    
    let prioridades_resultado: Result<Vec<PiroridadesQuery>, String> = formacao
        .par_iter()
        .map(|item_formacao| {
            let part_number = item_formacao.part_number;
            let qtd_formacao = item_formacao.qtd;
            let lote_min = item_formacao.loteminimo_original;
            let part_number_str = part_number.to_string();

            let em_producao = producao_set.contains(&part_number_str);
            let com_quebra_fimvu = quebra_fimvu_set.contains(&part_number_str);
            
            // ✅ Usar giro_map que já foi carregado
            if let Some(g) = giro_map.get(&part_number_str) {
                let minimum_turnover = g.minimum_turnover as i32;
                let current_turnover = g.current_turnover as i32;
                
                if (minimum_turnover == 0 && current_turnover == 0) || qtd_formacao <= 0 {
                    return Ok(PiroridadesQuery {
                        tool: part_number_str,
                        prioridade: "P404".to_string(),
                        index_prioridade: "0".to_string(),
                        lote_recalculado: false,
                        minimum_turnover,
                        current_turnover,
                    });
                }
                
                if em_producao || com_quebra_fimvu {

                    if let Some(lote_min) = lote_min {
                        // ✅ NOVA LÓGICA: verifica "formou lote?" PRIMEIRO
                        if qtd_formacao >= lote_min as i32 {
                            // Formou lote → P2 independente do giro
                            return Ok(PiroridadesQuery {
                                tool: part_number_str,
                                prioridade: "P2".to_string(),
                                index_prioridade: calc_index_prioridade_sync(current_turnover, minimum_turnover, lote_min as i32).unwrap_or("-".to_string()),
                                lote_recalculado: false,
                                minimum_turnover,
                                current_turnover,
                            });
                        }

                        // Não formou lote → verifica giro
                        if g.turnover_balance > 0 {
                            // Giro positivo → P4
                            return Ok(PiroridadesQuery {
                                tool: part_number_str,
                                prioridade: "P4".to_string(),
                                index_prioridade: calc_index_prioridade_sync(current_turnover, minimum_turnover, lote_min as i32).unwrap_or("-".to_string()),
                                lote_recalculado: false,
                                minimum_turnover,
                                current_turnover,
                            });
                        }

                        // Giro negativo → verifica estoque
                        if g.stock_balance > 0 && (g.stock_balance + g.turnover_balance) >= 0 {
                            return Ok(PiroridadesQuery {
                                tool: part_number_str,
                                prioridade: "P3".to_string(),
                                index_prioridade: calc_index_prioridade_sync(current_turnover, minimum_turnover, lote_min as i32).unwrap_or("-".to_string()),
                                lote_recalculado: false,
                                minimum_turnover,
                                current_turnover,
                            });
                        } else {
                            let estoque_seguranca = estoque_seg_map
                                .get(&part_number_str)
                                .map(|e| e.safety_stock)
                                .unwrap_or(0.0);
                            
                            let lead_time_valor = lead_time_map
                                .get(&part_number_str)
                                .map(|l| l.lead_time)
                                .unwrap_or(0.0);

                            match recalc_lote_min1_calc_only(
                                minimum_turnover, 
                                lote_min as i32, 
                                current_turnover,
                                estoque_seguranca,
                                lead_time_valor
                            ) {
                                Ok(lote_recalculado) if lote_recalculado > 0 => {
                                    if let Ok(mut updates) = updates_mutex.lock() {
                                        updates.push((part_number, lote_recalculado));
                                    }
                                    
                                    let prioridade = if (qtd_formacao as i64) >= lote_recalculado { "P1" } else { "P4" };
                                    return Ok(PiroridadesQuery {
                                        tool: part_number_str,
                                        prioridade: prioridade.to_string(),
                                        index_prioridade: calc_index_prioridade_sync(current_turnover, minimum_turnover, lote_min as i32).unwrap_or("-".to_string()),
                                        lote_recalculado: true,
                                        minimum_turnover,
                                        current_turnover,
                                    });
                                }
                                _ => {
                                    if let (Some(c), Some(a)) = (consumo_map.get(&part_number_str), afiacao_map.get(&part_number_str)) {
                                        match recalc_lote_min2_calc_only(current_turnover, c.consumo_diario, a.qtd_afiacoes) {
                                            Ok(lote_recalculado) => {
                                                if let Ok(mut updates) = updates_mutex.lock() {
                                                    updates.push((part_number, lote_recalculado));
                                                }
                                                
                                                let prioridade = if (qtd_formacao as i64) >= lote_recalculado { "P0" } else { "P1" };
                                                return Ok(PiroridadesQuery {
                                                    tool: part_number_str,
                                                    prioridade: prioridade.to_string(),
                                                    index_prioridade: calc_index_prioridade_sync(current_turnover, minimum_turnover, lote_min as i32).unwrap_or("-".to_string()),
                                                    lote_recalculado: true,
                                                    minimum_turnover,
                                                    current_turnover,
                                                });
                                            }
                                            Err(_) => {
                                                return Ok(PiroridadesQuery {
                                                    tool: part_number_str,
                                                    prioridade: "P402".to_string(),
                                                    index_prioridade: "0".to_string(),
                                                    lote_recalculado: true,
                                                    minimum_turnover,
                                                    current_turnover,
                                                });
                                            }
                                        }
                                    } else if afiacao_map.get(&part_number_str).is_none() {
                                        return Ok(PiroridadesQuery {
                                            tool: part_number_str,
                                            prioridade: "P400".to_string(),
                                            index_prioridade: "0".to_string(),
                                            lote_recalculado: true,
                                            minimum_turnover,
                                            current_turnover,
                                        });
                                    } else {
                                        return Ok(PiroridadesQuery {
                                            tool: part_number_str,
                                            prioridade: "P401".to_string(),
                                            index_prioridade: "0".to_string(),
                                            lote_recalculado: true,
                                            minimum_turnover,
                                            current_turnover,
                                        });
                                    }
                                }
                            }
                        }
                    } else {
                        return Ok(PiroridadesQuery {
                            tool: part_number_str,
                            prioridade: "P403".to_string(),
                            index_prioridade: "0".to_string(),
                            lote_recalculado: false,
                            minimum_turnover,
                            current_turnover,
                        });
                    }
                } else {
                    return Ok(PiroridadesQuery {
                        tool: part_number_str,
                        prioridade: "P5".to_string(),
                        index_prioridade: "0".to_string(),
                        lote_recalculado: false,
                        minimum_turnover,
                        current_turnover,
                    });
                }
            } else {
                return Ok(PiroridadesQuery {
                    tool: part_number_str,
                    prioridade: "P404".to_string(),
                    index_prioridade: "0".to_string(),
                    lote_recalculado: false,
                    minimum_turnover: 0,
                    current_turnover: 0,
                });
            }
        })
        .collect();

    let prioridades = prioridades_resultado?;

    println!("Executando atualizações do banco de dados em lote...");
    let updates = updates_mutex.into_inner().unwrap();
    batch_update_lote_minimo(updates).await?;

    // Salvar histórico CSV com todas as informações do cálculo
    if let Err(e) = salvar_historico_prioridades_csv(&prioridades, &formacao) {
        println!("⚠️ Aviso: falha ao salvar histórico CSV: {}", e);
        // Não propaga o erro — falha no CSV não deve impedir o retorno das prioridades
    }

    let duracao = inicio.elapsed();
    println!(
        "Fim da execução: {:?} (Duração: {:.2?})",
        chrono::Local::now(),
        duracao
    );

    Ok(prioridades)
}
// =======================================================================


// Função de cálculo do index de prioridade ==============================
fn calc_index_prioridade_sync(giro_atual: i32, giro_min: i32, lote_min: i32) -> Result<String, String> {
    let giro_puro = giro_min - lote_min;

    if giro_puro == 0 {
        return Err("Divisão por zero: giro_min - lote_min resultou em 0".to_string());
    }

    let resultado = giro_atual as f64 / giro_puro as f64;
    Ok(format!("{:.2}", resultado))
}
// =======================================================================


// Função para buscar estoque de segurança em dias =======================
#[derive(Debug, serde::Serialize)]
struct EstoqueSegurancaQuery {
    tool: String,
    safety_stock: f64,
}
async fn get_estoque_seguranca(part_numbers: &[i64]) -> Result<Vec<EstoqueSegurancaQuery>, String> {
    if part_numbers.is_empty() {
        return Ok(Vec::new());
    }

    let in_clause: String = part_numbers
        .iter()
        .map(|p| format!("'{}'", p))
        .collect::<Vec<_>>()
        .join(",");

    let query = format!(
        "
        SELECT 
            Tool, 
            CAST(AVG(PresetSafetyStock) AS FLOAT) AS SafetyStock
        FROM vw_Step5TurnoverSelections 
        WHERE Tool IN ({})
        GROUP BY Tool
        ", in_clause
    );

    let mut config = Config::new();
    config.host("10.21.71.70");
    config.port(1433);
    config.database("TOOLMANAGEMENT");
    config.authentication(AuthMethod::sql_server("toolmgnt.50014291.CtP_TEF1.read", "2mFag0_-(A5A"));
    config.trust_cert();
    config.encryption(tiberius::EncryptionLevel::NotSupported);

    let tcp = TcpStream::connect(config.get_addr()).await
        .map_err(|e| format!("Erro TCP: {}", e))?
        .compat();
    let mut client = Client::connect(config, tcp).await
        .map_err(|e| format!("Erro de conexão com SQL Server: {}", e))?;

    let mut result = Vec::new();

    let mut stream = client.query(&query, &[]).await
        .map_err(|e| format!("Erro na query: {}", e))?;

    while let Some(item) = stream.try_next().await.map_err(|e| format!("Erro no stream: {}", e))? {
        if let QueryItem::Row(row) = item {
            // ✅ CORREÇÃO: Trata NULL corretamente
            let safety_stock = row.try_get::<f64, _>(1)
                .ok()
                .flatten()
                .or_else(|| {
                    // Se falhar como f64, tenta como i32
                    row.try_get::<i32, _>(1)
                        .ok()
                        .flatten()
                        .map(|v| v as f64)
                })
                .unwrap_or(0.0);
            
            result.push(EstoqueSegurancaQuery {
                tool: row.get::<&str, _>(0).unwrap_or("").to_string(),
                safety_stock,
            });
        }
    }

    Ok(result)
}
// =======================================================================


// Função para buscar o lead time de afiação em dias =====================
#[derive(Debug, serde::Serialize)]
struct LeadTimeQuery {
    tool: String,
    lead_time: f64,
}
async fn get_lead_time(part_numbers: &[i64]) -> Result<Vec<LeadTimeQuery>, String> {
    if part_numbers.is_empty() {
        return Ok(Vec::new());
    }

    let in_clause: String = part_numbers
        .iter()
        .map(|p| format!("'{}'", p))
        .collect::<Vec<_>>()
        .join(",");

    let query = format!(
        "
        WITH ProcessosUnicos AS (
            SELECT 
                PartNumber,
                Type,
                Name,
                max(LeadTime) AS LeadTime
            FROM vw_RegisterSharpening 
            WHERE Type LIKE '%Afia%' 
                AND SharpeningProgram NOT LIKE '%est%' 
                AND Name NOT LIKE '%reset%'
            AND PartNumber IN ({})
            GROUP BY PartNumber, Type, Name
        )
        SELECT 
            PartNumber,
            CAST(SUM(LeadTime) AS FLOAT) AS LeadTime
        FROM ProcessosUnicos
        GROUP BY PartNumber;
        ", in_clause
    );

    let mut config = Config::new();
    config.host("10.21.71.70");
    config.port(1433);
    config.database("TOOLMANAGEMENT");
    config.authentication(AuthMethod::sql_server("toolmanagementtableau", "toolmanagementtableaudev"));
    config.trust_cert();
    config.encryption(tiberius::EncryptionLevel::NotSupported);

    let tcp = TcpStream::connect(config.get_addr()).await
        .map_err(|e| format!("Erro TCP: {}", e))?
        .compat();
    let mut client = Client::connect(config, tcp).await
        .map_err(|e| format!("Erro de conexão com SQL Server: {}", e))?;

    let mut result = Vec::new();

    let mut stream = client.query(&query, &[]).await
        .map_err(|e| format!("Erro na query: {}", e))?;

    while let Some(item) = stream.try_next().await.map_err(|e| format!("Erro no stream: {}", e))? {
        if let QueryItem::Row(row) = item {
            // ✅ CORREÇÃO: Trata NULL corretamente
            let lead_time = row.try_get::<f64, _>(1)
                .ok()
                .flatten()
                .or_else(|| {
                    // Se falhar como f64, tenta como i32
                    row.try_get::<i32, _>(1)
                        .ok()
                        .flatten()
                        .map(|v| v as f64)
                })
                .unwrap_or(0.0);
            
            result.push(LeadTimeQuery {
                tool: row.get::<&str, _>(0).unwrap_or("").to_string(),
                lead_time,
            });
        }
    }

    Ok(result)
}
// =======================================================================


// Função para recalcular lote mínimo 1 ==================================
fn recalc_lote_min1_calc_only(
    giro_min: i32, 
    lote_min: i32, 
    giro_atual: i32,
    estoque_seguranca: f64,
    lead_time: f64
) -> Result<i64, String> {
    // Calcular FerrEstoqueSeg
    let ferr_estoque_seg = (giro_min - lote_min) as f64 
        + ((lote_min - giro_min) as f64) / (estoque_seguranca + lead_time);
    
    // Calcular giro_puro com FerrEstoqueSeg
    let giro_puro = giro_min as f64 - lote_min as f64 - ferr_estoque_seg;

    let giro_real = giro_atual as f64 - giro_puro;

    // Calcular novo lote mínimo
    let novo_lote_min = if giro_real > lote_min as f64 {
        lote_min as f64 * 0.6
    } else {
        giro_real * 0.6
    };

    let novo_lote_min_arredondado = novo_lote_min.round() as i64;
    
    Ok(novo_lote_min_arredondado)
}
// =======================================================================


// Função para recalcular lote mínimo 2 ==================================
fn recalc_lote_min2_calc_only(giro_atual: i32, consumo_diario: f64, num_op_afiacao: i32) -> Result<i64, String> {
    let novo_lote_min = giro_atual as f64 - (consumo_diario * num_op_afiacao as f64);
    let mut novo_lote_min_arredondado = novo_lote_min.round() as i64;

    if novo_lote_min_arredondado < 0 {
        novo_lote_min_arredondado = 0;
    }

    Ok(novo_lote_min_arredondado)
}
// =======================================================================


// Função para atualização em LOTE =======================================
async fn batch_update_lote_minimo(updates: Vec<(i64, i64)>) -> Result<(), String> {
    if updates.is_empty() {
        return Ok(());
    }

    let conn = get_db_connection()?;
    let mut stmt = conn.prepare("UPDATE LoteMinimo SET LoteMinimo = ?1 WHERE PartNumber = ?2")
        .map_err(|e| e.to_string())?;
    
    for (part_number, novo_lote_min) in updates {
        stmt.execute(params![novo_lote_min, part_number])
            .map_err(|e| e.to_string())?;
        println!("UPDATE para {}: lote = {}", part_number, novo_lote_min);
    }

    Ok(())
}
// =======================================================================


// Função para substituir valores do lote mínimo =========================
async fn sub_lote_minimo() -> Result<String, String> {
    let mut conn = get_db_connection()?;
    
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    tx.execute("DELETE FROM LoteMinimo", []).map_err(|e| e.to_string())?;
    tx.execute("INSERT INTO LoteMinimo SELECT * FROM LoteMinimoOriginal", []).map_err(|e| e.to_string())?;

    tx.commit().map_err(|e| e.to_string())?;



    Ok("Lote mínimo substituído com sucesso.".to_string())
}
// =======================================================================




// ||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||








// |||||||||||||||||||||||||||||||||||||||||||||||||||||| FUNÇÕES PRINCIPAIS ||||||||||||||||||||||||||||||||||||||||||||||||||||||


// Função principal de cálculo da formação ===============================
#[derive(Debug, serde::Serialize)]
struct MovimentoCalculado {
    qtd: i32,
    data: String,
    tipo: String, // "Ordem" ou "Apontamento"
    sap_order_number: Option<i64>
}
#[command]
fn calculo() -> Result<String, String> {
    let formacao = get_formacao()?;
    let ordens = get_ordens()?;
    let apontamentos = get_apontamentos()?;

    let mut resultado_final = Vec::new();

    // Para cada PartNumber em Formacao
    for item_formacao in formacao.iter() {
        let part_number = item_formacao.part_number;
        let qtd_formacao = item_formacao.qtd;
        
        // Buscar UltimaAtualizacao da Formacao no banco
        let ultima_atualizacao = get_ultima_atualizacao_formacao(part_number)?;

        // Buscar Ordens com mesmo PartNumber e DataAbertura > UltimaAtualizacao
        let ordens_filtradas: Vec<&OrdemEntry> = ordens.iter()
            .filter(|ordem| {
                ordem.part_number == part_number && 
                comparar_datas_formatadas(&ordem.data_abertura, &ultima_atualizacao)
            })
            .collect();

        // Buscar Apontamentos com mesmo PartNumber e Data > UltimaAtualizacao
        let apontamentos_filtrados: Vec<&ApontamentoEntry> = apontamentos.iter()
            .filter(|apontamento| {
                apontamento.part_number == part_number && 
                comparar_datas_formatadas(&apontamento.data, &ultima_atualizacao)
            })
            .collect();

        // Criar lista única com todos os movimentos
        let mut movimentos = Vec::new();

        // Adicionar Ordens (com Qtd negativa)
        for ordem in ordens_filtradas {
            movimentos.push(MovimentoCalculado {
                qtd: -ordem.qtd, // Qtd das Ordens deve ser negativa
                data: ordem.data_abertura.clone(),
                tipo: "Ordem".to_string(),
                sap_order_number: Some(ordem.saporder_number),
            });
        }

        // Adicionar Apontamentos (com Qtd positiva)
        for apontamento in apontamentos_filtrados {
            movimentos.push(MovimentoCalculado {
                qtd: apontamento.qtd,
                data: apontamento.data.clone(),
                tipo: "Apontamento".to_string(),
                sap_order_number: None, // Apontamentos não têm SapOrderNumber
            });
        }

        // Ordenar por data (do mais antigo para o mais novo)
        movimentos.sort_by(|a, b| comparar_datas_para_ordenacao(&a.data, &b.data));

        // Calcular nova quantidade acumulativa
        let mut qtd_atual = qtd_formacao;
        
        for movimento in &movimentos {
            qtd_atual += movimento.qtd;
            
            // Verificar se o resultado é negativo e se é uma Ordem
            if qtd_atual < 0 && movimento.tipo == "Ordem" {
                if let Some(sap_order_number) = movimento.sap_order_number {
                    // Converter a data para o formato do banco (YYYY-MM-DD HH:MM:SS)
                    let data_banco = converter_data_para_banco(&movimento.data)?;

                    let ordem_status = ordens.iter()
                        .find(|ordem| ordem.saporder_number == sap_order_number)
                        .map(|ordem| ordem.status.clone())
                        .unwrap_or("Desconhecido".to_string());
                    
                    // Criar ocorrência
                    let conn = get_db_connection()?;
                    let mut stmt = conn.prepare(
                        "SELECT COUNT(*) FROM Ocorrencias WHERE SapOrderNumber = ?1 AND OrdemStatus = ?2"
                    ).map_err(|e| format!("Erro ao preparar query de verificação de ocorrência: {}", e))?;
                    let ocorrencia_existente: i64 = stmt.query_row(
                        params![sap_order_number, &ordem_status],
                        |row| row.get(0)
                    ).map_err(|e| format!("Erro ao verificar ocorrência existente: {}", e))?;

                    // Só cria ocorrência se ainda não existir uma com o mesmo SapOrderNumber + OrdemStatus
                    if ocorrencia_existente == 0 {
                        criar_ocorrencia(
                            part_number,
                            sap_order_number,
                            &data_banco,
                            "Pendente",
                            &ordem_status,
                        )?;
                    }
                }
            }
        }

        // Atualizar a Formacao no banco de dados se houve movimentos
        if !movimentos.is_empty() {
            let agora = chrono::Local::now().format("%Y-%m-%d %H:%M:%S").to_string();
            atualizar_formacao(part_number, qtd_atual, &agora)?;
        }

        // Adicionar ao resultado final
        resultado_final.push(format!(
            "PartNumber: {}, QtdOriginal: {}, QtdFinal: {}, Movimentos: {}",
            part_number, qtd_formacao, qtd_atual, movimentos.len()
        ));
    }

    Ok(resultado_final.join("\n"))
}
// =======================================================================


// Função para atualizar Formacao no banco ===============================
fn atualizar_formacao(part_number: i64, nova_qtd: i32, data_atualizacao: &str) -> Result<(), String> {
    let conn = get_db_connection()?;
    conn.execute(
        "UPDATE Formacao SET Qtd = ?, UltimaAtualizacao = ? WHERE PartNumber = ?",
        [nova_qtd.to_string(), data_atualizacao.to_string(), part_number.to_string()]
    ).map_err(|e| format!("Erro ao atualizar Formacao: {}", e))?;
    
    Ok(())
}
// =======================================================================


// Função que busca ordens recentes no SQLServer =========================
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct BuscarParams {
    data_minima: String,
}
#[derive(Debug, serde::Serialize)]
struct OrdemQuery {
    tool: String,
    sap_order_number: String,
    qtd: i32,
    description: String,
    date: String
}
#[command]
async fn buscar_dados_sqlserver(params: BuscarParams) -> Result<Vec<OrdemQuery>, String> {
    let data_minima = params.data_minima;

    // Configurar a conexão
    let mut config = Config::new();
    config.host("10.21.71.70");
    config.port(1433);
    config.database("TOOLMANAGEMENT");
    config.authentication(AuthMethod::sql_server("toolmgnt.50014291.CtP_TEF1.read", "2mFag0_-(A5A"));
    config.trust_cert();
    config.encryption(tiberius::EncryptionLevel::NotSupported);

    // Estabelecer conexão TCP e compatibilizar
    let tcp = TcpStream::connect(config.get_addr())
        .await
        .map_err(|e| format!("Erro TCP: {}", e))?
        .compat();

    let mut client = Client::connect(config, tcp)
        .await
        .map_err(|e| format!("Erro de conexão com SQL Server: {}", e))?;

    let query = format!("
       with x as(
            select 
                sapordernumber,
                sum(CASE
                        WHEN Workstation = 'Retífica de Diâmetro' THEN 1
                        WHEN (Workstation is null or Workstation = 'Formação de Lote') THEN 0
                        ELSE NULL
                END) as a,
                sum(case
                        when NewStatus = 'Fechado' then 1
                        else 0 
                    end) as b
        
            from vw_RelatorioRastreabilidade-- where SapOrderNumber = '685400114495'
            where date >= '2025-01-01'
            group by SapOrderNumber
            )
        ,y as (
            select distinct 
                NroOrdemSAP,
                Processo 
            from vw_TurnOverManagementOrders 
            where Processo = 'Afiação'
        )
        ,logica as (
        SELECT 
            t1.Tool,
            x.sapordernumber,
            CASE
                WHEN t1.Date = MIN(t1.Date) OVER (PARTITION BY t1.SapOrderNumber) and (t1.Description like 'Abriu%') and x.a = 0 THEN 
                    t1.QuantityInOrder
                WHEN (t1.Description LIKE 'Refugou%') and x.a = 0 THEN
                    CAST(SUBSTRING(t1.Description, PATINDEX('%[0-9]%', t1.Description),
                    PATINDEX('%[^0-9]%', STUFF(t1.Description, 1, PATINDEX('%[0-9]%', t1.Description) - 1, '')) - 1) AS INT)
                when (x.a = 1 and x.b > 0) and Description like 'Fechou%' then
                    -t1.QuantityInOrder
            END AS qtd,
            t1.Description,
            t1.Date,
            x.a,
            x.b
        FROM 
            vw_RelatorioRastreabilidade AS t1
            inner join y on y.NroOrdemSAP = t1.SapOrderNumber
            inner join x on x.SapOrderNumber = t1.SapOrderNumber
        WHERE
            t1.Date >= '{data_minima}'
            and ((x.a = 1 and x.b > 0) or (a=0))
        )
        
        select 
            Tool,
            SapOrderNumber,
            qtd,
            Description,
            Date
        from logica  
        where qtd is not null
        order by date desc
    ");

    // Executar a query
    let mut stream = client
        .query(query, &[])
        .await
        .map_err(|e| format!("Erro na query: {}", e))?;

    let mut resultados = Vec::new();

    // Processar o stream item por item
    while let Some(item) = stream.try_next().await.map_err(|e| format!("Erro no stream: {}", e))? {
        match item {
            QueryItem::Row(row) => {
                // Extrair valores da row
                let tool: String = row.get::<&str, _>(0).unwrap_or("").to_string();
                let sap_order_number: String = row.get::<&str, _>(1).unwrap_or("").to_string();
                let qtd: i32 = row.get::<i32, _>(2).unwrap_or(0);
                let description: String = row.get::<&str, _>(3).unwrap_or("").to_string();
                
                let naive_date: Option<NaiveDateTime> = row.get(4);
                let date_str = naive_date
                    .map(|d| d.format("%Y-%m-%d %H:%M:%S").to_string())
                    .unwrap_or_else(|| "1970-01-01 00:00:00".to_string());

                resultados.push(OrdemQuery {
                    tool,
                    sap_order_number,
                    qtd,
                    description,
                    date: date_str,
                });
            },
            QueryItem::Metadata(_) => {
                // Ignorar metadata
                continue;
            }
        }
    }

    Ok(resultados)
}
// =======================================================================


// Função para pegar a data mais recente da ordem no banco Ordens ========
fn get_data_mais_recente() -> Result<String, String> {
    let conn = get_db_connection()?;
    let mut stmt = conn
        .prepare("SELECT MAX(DataModificacao) FROM Ordens")
        .map_err(|e| e.to_string())?;

    let data: Option<String> = stmt.query_row([], |row| row.get(0)).map_err(|e| e.to_string())?;

    // Se não houver dados, retorna uma data padrão segura
    Ok(data.unwrap_or_else(|| "2025-07-09 00:00:00".to_string()))
}
// =======================================================================


// Função principal que sincroniza o banco Ordens(SQLite) com as ordens do SQLServer
#[command]
async fn sincronizar_ordens() -> Result<String, String> {
    let data_mais_recente = get_data_mais_recente()?;

    // Busca os dados mais novos no SQL Server
    let novas_ordens = buscar_dados_sqlserver(BuscarParams {
        data_minima: data_mais_recente.clone(),
    })
    .await?;

    let conn = get_db_connection()?;

    for ordem in novas_ordens {
        // Converter campos conforme necessário
        let part_number: i64 = ordem.tool.parse().unwrap_or(0);
        let sap_order_number: i64 = ordem.sap_order_number.parse().unwrap_or(0);
        let qtd = ordem.qtd;
        let data_abertura = &ordem.date;
        let data_modificacao = &ordem.date;
        let status = &ordem.description;

        let mut check_stmt = conn
            .prepare("SELECT COUNT(*) FROM Ordens WHERE PartNumber = ?1 AND SapOrderNumber = ?2 AND DataModificacao = ?3 AND Status = ?4 AND Qtd = ?5")
            .map_err(|e| e.to_string())?;

        let existe: i64 = check_stmt
            .query_row((part_number, sap_order_number, data_modificacao, status, qtd), |row| row.get(0))
            .map_err(|e| e.to_string())?;

        if existe == 0 {
            conn.execute(
                "INSERT OR IGNORE INTO Ordens (PartNumber, SapOrderNumber, Qtd, DataAbertura, DataModificacao, Status)
                VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                (
                    part_number,
                    sap_order_number,
                    qtd,
                    data_abertura,
                    data_modificacao,
                    status,
                ),
            )
            .map_err(|e| e.to_string())?;
        }
    }

    let _ = calculo();
    Ok(format!("Novas ordens sincronizadas."))
}
// =======================================================================


// ||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||||








#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            create_apontamento, // Criar apontamento na tabela 'Apontamentos'
            create_refugo, // Criar apontamento de refugo na tabela de 'Refugos'
            get_partnumbers, // Retorna os PN que estão na 'Formacao'
            get_formacao, // Retorna os valores da 'Formacao', com PN, Qtd e DataModi
            get_ocorrencias, // Retorna a tabela 'Ocorrencias'
            get_loteminimo, // Retorna os valores de 'LoteMinimo' de cada PN
            get_comparacao_lotes, // Retorna True ou False para a comparação da Qtd da 'Formacao' com a QtdMinima do 'LoteMinimo'
            get_ordens, // Retorna todas as ordens da tabela 'Ordens'
            get_apontamentos, // Retorna os dados da tabela 'Apontamentos'
            get_refugos, // Retorna os dados da tabela 'Refugos'
            abrir_excel, // Abre o arquivo excel
            corrigir_qtd, // Função de correção
            enviar_email_refugos, // Função de criação de relatório de refugo
            calculo, // Função principal que faz o cálculo de formacao
            buscar_dados_sqlserver, // Busca dados do SQL Server
            sincronizar_ordens, // Função que sincroniza dados recentes de ordens do SQLite com o SQLServer e chama a função calculo()
            get_loteminimo_by_partnumber, // Funçao que retorna o lote minimo do pn passado como parâmetro
            get_ordens_completo, // Função para puxar e mostrar todas as ordens formatadas para enviar ao frontend
            calculo_prioridade, // Função de cálculo para priorização de ferramentas para afiação
            get_ferramentas_em_afiacao, // Função que retorna uma lista de ferramentas com ordens de afiação abertas
            salvar_horario_ultima_atualizacao, // Função que salva horário da última atualização de prioridades no banco
            obter_horario_ultima_atualizacao, // Função para obter o horário da última atualização de prioridades
            atualizar_runners, // Função para atualizar e retornar as ferramentas que são runners
            atualizar_loteminimo_original, // Função para atualizar o Lot Minimo com base no ToolManagement
        ])
        .run(tauri::generate_context!())
        .expect("❌ erro ao iniciar aplicação Tauri");
}
