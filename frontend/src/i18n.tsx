import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Languages } from "lucide-react";

export type AppLanguage = "pt" | "en" | "fr";
export type LanguagePreference = "system" | AppLanguage;

const STORAGE_KEY = "cullstudio.language";

const messages: Record<AppLanguage, Record<string, string>> = {
  pt: {
    "Language": "Idioma",
    "System default": "Idioma do sistema",
    "Preferências": "Preferências",
    "Geral": "Geral",
    "Culling por defeito": "Culling por defeito",
    "Workflow": "Fluxo de trabalho",
    "Privacidade e armazenamento": "Privacidade e armazenamento",
    "Aplicação externa": "Aplicação externa",
    "Reabrir o último álbum": "Reabrir o último álbum",
    "Confirmar antes de enviar ficheiros para a Lixeira": "Confirmar antes de enviar ficheiros para a Lixeira",
    "Verificar atualizações manualmente": "Verificar atualizações manualmente",
    "Abrir CullStudio ao iniciar sessão": "Abrir CullStudio ao iniciar sessão",
    "Mostrar informações técnicas nas Preferências": "Mostrar informações técnicas nas Preferências",
    "Abrir pasta de dados": "Abrir pasta de dados",
    "Limpar cache de miniaturas": "Limpar cache de miniaturas",
    "Cache limpa": "Cache limpa",
    "Incluir subpastas ao criar um álbum": "Incluir subpastas ao criar um álbum",
    "Preservar estrutura de subpastas ao exportar": "Preservar estrutura de subpastas ao exportar",
    "Incluir RAW emparelhados nas operações": "Incluir RAW emparelhados nas operações",
    "O processamento, o catálogo e as correções permanecem neste computador. Nenhuma fotografia é enviada para a cloud.":
      "O processamento, o catálogo e as correções permanecem neste computador. Nenhuma fotografia é enviada para a cloud.",
    "Versão {version} · {platform}/{arch}": "Versão {version} · {platform}/{arch}",
    "Restaurar padrões": "Restaurar padrões",
    "Guardar": "Guardar",
    "CPU Vision": "Processamento por CPU",
    "MediaPipe Ready": "MediaPipe pronto",
    "Fallback/Auto": "Alternativa / automático",
    "Scene AI unavailable — basic mode": "IA de cena indisponível — modo básico",
    "Automated AI Culling": "Culling automático com IA",
    "AI-Assisted Culling": "Culling assistido por IA",
    "Manual Culling": "Culling manual",
    "Confiança IA: {percent}%": "Confiança IA: {percent}%",
    "IA: {status}": "IA: {status}",
    "Sugestão IA: {status}": "Sugestão IA: {status}",
    "A rever": "A rever",
    "Todas as Rejeitadas": "Todas as Rejeitadas",
    "Fotos para comparar: {count}/{max}": "Fotos para comparar: {count}/{max}",
    "Limpar seleção": "Limpar seleção",
    "Comparar selecionadas": "Comparar selecionadas",
    "Remover selecionadas ({count})": "Remover selecionadas ({count})",
    "Selecionar para comparar": "Selecionar para comparar",
    "Remover da seleção para comparar": "Remover da seleção para comparar",
    "Limite de 10 fotos para comparação": "Limite de 10 fotos para comparação",
    "Reanalisar": "Reanalisar",
    "A reanalisar...": "A reanalisar...",
    "Reanalisar todas as fotografias do álbum": "Reanalisar todas as fotografias do álbum",
    "Reanalisar todas as fotografias e atualizar cenas e rostos?": "Reanalisar todas as fotografias e atualizar cenas e rostos?",
    "A reanálise falhou.": "A reanálise falhou.",
    "Ensinar a IA": "Ensinar a IA",
    "As correções ficam neste computador e ajudam a sugerir correções em fotos semelhantes.": "As correções ficam neste computador e ajudam a sugerir correções em fotos semelhantes.",
    "Categoria correta da foto": "Categoria correta da foto",
    "Usar deteção IA: {category}": "Usar deteção IA: {category}",
    "Aprendido de fotos corrigidas: {category} · similaridade {percent}%": "Aprendido de fotos corrigidas: {category} · similaridade {percent}%",
    "Aplicar sugestão": "Aplicar sugestão",
    "Há pessoas ou rostos nesta foto?": "Há pessoas ou rostos nesta foto?",
    "Não há": "Não há",
    "Sim, há": "Sim, há",
    "Voltar à deteção IA": "Voltar à deteção IA",
    "Fotos corrigidas semelhantes indicam: {presence} · similaridade {percent}%": "Fotos corrigidas semelhantes indicam: {presence} · similaridade {percent}%",
    "As deteções de rosto nesta foto serão ignoradas na triagem.": "As deteções de rosto nesta foto serão ignoradas na triagem.",
    "Não foi possível guardar a correção.": "Não foi possível guardar a correção.",
    "IA detetou: {category}": "IA detetou: {category}",
    "Pontuação relativa do modelo; não é uma probabilidade calibrada.": "Pontuação relativa do modelo; não é uma probabilidade calibrada.",
    "Score": "Pontuação",
    "Face & Eye Loupe": "Lupa de rosto e olhos",
    "Top IA": "Melhor IA",
    "Pick (P)": "Selecionar (P)",
    "Reject (X)": "Rejeitar (X)",
    "all": "Todas",
    "auto": "Automático",
    "none": "Nenhuma",
    "red": "Vermelho",
    "yellow": "Amarelo",
    "green": "Verde",
    "blue": "Azul",
    "purple": "Roxo",
    "portrait": "Retrato",
    "wedding_event": "Casamento / evento",
    "landscape": "Paisagem",
    "sports_action": "Desporto / ação",
    "product": "Produto",
    "accidental": "Acidental",
    "conservative": "Conservador",
    "balanced": "Equilibrado",
    "aggressive": "Agressivo",
    "Cull logs": "Registos de culling",
    "Easy report": "Relatório fácil",
    "No cull logs yet. Run a cull first.": "Ainda não há registos de culling. Executa primeiro um culling.",
    "Select a cull run to analyze it.": "Seleciona uma execução de culling para a analisar.",
    "Photos checked": "Fotografias verificadas",
    "Keepers": "Selecionadas",
    "Rejected": "Rejeitadas",
    "Why photos were rejected": "Porque foram rejeitadas fotografias",
    "Nothing was rejected.": "Nada foi rejeitado.",
    "Scenes found": "Cenas encontradas",
    "AI used": "IA utilizada",
    "Scene AI: worked": "IA de cena: funcionou",
    "photos classified": "fotografias classificadas",
    "Faces": "Rostos",
    "in": "em",
    "photos": "fotografias",
    "Full technical log: use the TXT, JSON or CSV export above.": "Registo técnico completo: usa a exportação TXT, JSON ou CSV acima.",
    "Search photos...": "Pesquisar fotografias...",
  },
  en: {
    "Language": "Language",
    "Preferências": "Preferences",
    "Geral": "General",
    "Culling por defeito": "Default culling",
    "Workflow": "Workflow",
    "Privacidade e armazenamento": "Privacy and storage",
    "Aplicação externa": "External application",
    "Reabrir o último álbum": "Reopen the last album",
    "Confirmar antes de enviar ficheiros para a Lixeira": "Confirm before sending files to Trash",
    "Verificar atualizações manualmente": "Check for updates manually",
    "Abrir CullStudio ao iniciar sessão": "Open CullStudio at login",
    "Mostrar informações técnicas nas Preferências": "Show technical information in Preferences",
    "Abrir pasta de dados": "Open data folder",
    "Limpar cache de miniaturas": "Clear thumbnail cache",
    "Cache limpa": "Cache cleared",
    "Incluir subpastas ao criar um álbum": "Include subfolders when creating an album",
    "Preservar estrutura de subpastas ao exportar": "Preserve subfolder structure during export",
    "Incluir RAW emparelhados nas operações": "Include paired RAW files in operations",
    "O processamento, o catálogo e as correções permanecem neste computador. Nenhuma fotografia é enviada para a cloud.":
      "Processing, catalog data, and corrections stay on this computer. No photographs are uploaded to the cloud.",
    "Versão {version} · {platform}/{arch}": "Version {version} · {platform}/{arch}",
    "Restaurar padrões": "Restore defaults",
    "Guardar": "Save",
    "System default": "System default",
    "CullStudio · Triagem de fotografias com IA": "CullStudio · AI Photo Culling",
    "Apple Silicon MPS": "Apple Silicon MPS",
    "CPU Vision": "CPU processing",
    "MediaPipe Ready": "MediaPipe ready",
    "Fallback/Auto": "Fallback / automatic",
    "A preparar modelos...": "Preparing models...",
    "Pré-carregar IA": "Preload AI",
    "Novo Álbum": "New album",
    "Arrasta uma pasta ou fotografias, ou clica para importar": "Drag a folder or photos here, or click to import",
    "Suporta RAW (CR2, CR3, NEF, ARW, RAF, ORF, DNG), JPEG, HEIC e PNG · Agrupamento automático de pares RAW+JPEG":
      "Supports RAW (CR2, CR3, NEF, ARW, RAF, ORF, DNG), JPEG, HEIC, and PNG · Automatically pairs RAW+JPEG",
    "Álbuns Recentes ({count})": "Recent albums ({count})",
    "Ainda não criaste nenhum álbum. Clica em Novo Álbum para começar o teu primeiro culling com IA.":
      "You haven't created an album yet. Click New album to start your first AI cull.",
    "Cancelar análise": "Cancel analysis",
    "Cancelar": "Cancel",
    "Apagar álbum": "Delete album",
    "Remover ({count})": "Remove ({count})",
    "Remover fotografias correspondentes aos filtros atuais do álbum":
      "Remove photos matching the current filters from this album",
    "Aplica um filtro antes de remover fotografias": "Apply a filter before removing photos",
    "Remover fotografias do álbum?": "Remove photos from the album?",
    "Serão removidas {count} fotografias do álbum do CullStudio. Os ficheiros originais permanecem no disco; só são removidas as entradas do álbum, incluindo classificações e análise.":
      "{count} photos will be removed from this CullStudio album. Original files stay on disk; only their album entries, ratings, and analysis are removed.",
    "A remover...": "Removing...",
    "Remover do álbum": "Remove from album",
    "{count} fotografias removidas do álbum. Os ficheiros originais permanecem no disco.":
      "{count} photos removed from the album. Original files remain on disk.",
    "Serão removidas {count} fotografias do álbum e os ficheiros originais enviados para a Lixeira do sistema, incluindo RAW emparelhados. Podes restaurá-los a partir da Lixeira.":
      "{count} photos will be removed from the album and the original files, including paired RAW files, will be sent to the system Trash. You can restore them from the Trash.",
    "Enviar também os ficheiros originais para a Lixeira": "Also send original files to the system Trash",
    "Os ficheiros também usados por outras fotografias do catálogo não podem ser enviados para a Lixeira. Remove primeiro essas entradas ou desmarca esta opção.":
      "Files also used by other photos in the catalog cannot be sent to the Trash. Remove those entries first or uncheck this option.",
    "Enviar para a Lixeira e remover do álbum": "Send to Trash and remove from album",
    "{count} fotografias removidas; {files} ficheiros originais enviados para a Lixeira.":
      "{count} photos removed; {files} original files sent to the Trash.",
    "Alguns ficheiros não foram enviados para a Lixeira; verifica estes caminhos: {paths}":
      "Some files could not be sent to the Trash; check these paths: {paths}",
    "Não foi possível remover as fotografias do álbum.": "Could not remove the photos from the album.",
    "Não é possível remover fotografias enquanto o álbum está a ser analisado.":
      "Photos cannot be removed while the album is being analyzed.",
    "Uma ou mais fotografias não pertencem a este álbum.":
      "One or more photos do not belong to this album.",
    "Alguns ficheiros também são usados por outras fotografias do catálogo.":
      "Some files are also used by other photos in the catalog.",
    "Seleciona pelo menos uma fotografia para remover.": "Select at least one photo to remove.",
    "Não foi possível cancelar a análise.": "Could not cancel the analysis.",
    "Não foi possível apagar o álbum.": "Could not delete the album.",
    "Não foi possível ligar ao backend. A tentar novamente…": "Could not reach the backend. Retrying…",
    "Tentar novamente": "Retry",
    "Análise cancelada pelo utilizador.": "Analysis cancelled by the user.",
    "A análise deste álbum ainda está em curso.": "This album is still being analyzed.",
    "O processamento ainda está a terminar. Tenta apagar o álbum novamente.": "Processing is still finishing. Try deleting the album again.",
    "O processamento ainda está a terminar. Tenta cancelar novamente.": "Processing is still finishing. Try cancelling again.",
    "Nenhuma fotografia compatível encontrada nos ficheiros selecionados.": "No compatible photos found in the selected files.",
    "A indexar...": "Indexing...",
    "A analisar com IA...": "Analyzing with AI...",
    "Erro: {message}": "Error: {message}",
    "Análise cancelada · {analyzed}/{total} fotos analisadas": "Analysis cancelled · {analyzed}/{total} photos analyzed",
    "Selecionadas": "Selected",
    "Duplicados": "Duplicates",
    "Total": "Total",
    "A aguardar análise...": "Waiting for analysis...",
    "A carregar álbum...": "Loading album...",
    "Álbuns": "Albums",
    "{selected} selecionadas · {total} fotos ·": "{selected} selected · {total} photos ·",
    "IA {analyzed}/{total} ({percent}%)": "AI {analyzed}/{total} ({percent}%)",
    "Grelha": "Grid",
    "Lupa": "Loupe",
    "Comparar": "Compare",
    "Agrupar/Desagrupar Stacks de Duplicados": "Collapse/expand duplicate stacks",
    "Stacks Agrupados": "Stacks collapsed",
    "Tudo Expandido": "All expanded",
    "Tamanho das miniaturas": "Thumbnail size",
    "Atalhos de Teclado": "Keyboard shortcuts",
    "Atalhos Profissionais": "Keyboard shortcuts",
    "Navegar fotos": "Navigate photos",
    "Pick / Reject / Limpar": "Keep / Reject / Clear",
    "Estrelas / Limpar": "Stars / Clear",
    "Vermelho / Amarelo / Verde / Azul": "Red / Yellow / Green / Blue",
    "Grelha / Lupa": "Grid / Loupe",
    "Comparar lado a lado": "Compare side by side",
    "Zoom 100% nos Olhos (Lupa)": "100% eye zoom (Loupe)",
    "Expandir / Colapsar Stack": "Expand / collapse stack",
    "Regras IA": "AI settings",
    "Exportar / XMP": "Export / XMP",
    "Todas as Fotos": "All photos",
    "Selecionadas (Key)": "Selected (keepers)",
    "Todas as Rejeitadas": "All rejected",
    "Fotos para comparar: {count}/{max}": "Photos to compare: {count}/{max}",
    "Limpar seleção": "Clear selection",
    "Comparar selecionadas": "Compare selected",
    "Remover selecionadas ({count})": "Remove selected ({count})",
    "Selecionar para comparar": "Select for comparison",
    "Remover da seleção para comparar": "Remove from comparison selection",
    "Limite de 10 fotos para comparação": "Limit of 10 photos per comparison",
    "Desfocadas": "Blurry",
    "Olhos Fechados": "Closed eyes",
    "Má Exposição": "Poor exposure",
    "Acidentais": "Accidental",
    "Procurar ficheiro...": "Search files...",
    "Ordenar por": "Sort by",
    "Hora de Captura": "Capture time",
    "Score IA (Maior primeiro)": "AI score (highest first)",
    "Nitidez (Maior primeiro)": "Sharpness (highest first)",
    "Nome do Ficheiro": "File name",
    "Classificação IA": "AI status",
    "Limpar filtros": "Clear filters",
    "Flags Manuais": "Manual flags",
    "Todas": "All",
    "Classificação por estrelas": "Star rating",
    "Etiqueta de Cor": "Color label",
    "Apenas com rostos": "Faces only",
    "Categoria Detetada": "Detected category",
    "Cenas detetadas": "Detected scenes",
    "Rostos detetados": "Detected faces",
    "Rosto anterior": "Previous face",
    "Rosto seguinte": "Next face",
    "Mostrar fotos desta cena": "Show photos from this scene",
    "Abrir fotografia": "Open photo",
    "Sem rostos detetados nos resultados atuais.": "No faces detected in the current results.",
    "Todas as Categorias": "All categories",
    "Objetiva (EXIF)": "Lens (EXIF)",
    "Todas as Objetivas": "All lenses",
    "Nenhuma fotografia corresponde aos filtros atuais.": "No photos match the current filters.",
    "A carregar...": "Loading...",
    "Key Photo do Stack": "Stack key photo",
    "Colapsar stack": "Collapse stack",
    "Expandir stack": "Expand stack",
    "Olhos fechados detetados": "Closed eyes detected",
    "Pick (P)": "Keep (P)",
    "Reject (X)": "Reject (X)",
    "Comparar Stack (C)": "Compare stack (C)",
    "Seleciona uma fotografia para inspecionar métricas IA, olhos e EXIF.":
      "Select a photo to inspect AI metrics, eyes, and EXIF.",
    "Score": "Score",
    "Face & Eye Loupe": "Face & eye loupe",
    "Sem rostos detetados (critério de paisagem/cena aplicado).": "No faces detected (scene criteria applied).",
    "Rosto {number}": "Face {number}",
    "Olho Esq": "Left eye",
    "Olho Dir": "Right eye",
    "Esq:": "Left:",
    "Dir:": "Right:",
    "Olhos Abertos": "Eyes open",
    "Foco": "Focus",
    "Métricas Técnicas IA": "AI technical metrics",
    "Nitidez nos Olhos": "Eye sharpness",
    "Expressão / Sorriso": "Expression / smile",
    "Nitidez Sujeito": "Subject sharpness",
    "Nitidez Global": "Overall sharpness",
    "Exposição": "Exposure",
    "Composição": "Composition",
    "Decisão Manual": "Manual decision",
    "Limpar (U)": "Clear (U)",
    "Estrelas (1–5):": "Stars (1–5):",
    "Cor (6–9):": "Color (6–9):",
    "EXIF & Ficheiro": "EXIF & file",
    "Ficheiro": "File",
    "Resolução": "Resolution",
    "Câmara": "Camera",
    "Objetiva": "Lens",
    "Definições": "Settings",
    "Captura": "Captured",
    "RAW emparelhado:": "Paired RAW:",
    "Mostrar no Finder": "Show in file manager",
    "Seleciona um stack ou 2–10 fotos para comparar lado a lado.": "Select a stack or 2–10 photos to compare side by side.",
    "Comparação Sincronizada ({count} fotos)": "Synchronized comparison ({count} photos)",
    "· Arrasta qualquer painel para mover todas em simultâneo": "· Drag any panel to move them all together",
    "Repor zoom sincronizado": "Reset synchronized zoom",
    "Top IA": "Top AI",
    "Eleger (Pick)": "Keep (Pick)",
    "Remover da comparação": "Remove from comparison",
    "Seleciona uma fotografia para abrir na Lupa.": "Select a photo to view in the loupe.",
    "Zoom nos olhos / 100% (Z)": "Eye zoom / 100% (Z)",
    "Zoom Olhos (Z)": "Eye zoom (Z)",
    "Repor zoom": "Reset zoom",
    "Novo Álbum de Culling": "New culling album",
    "Pasta ou fotografias (RAW / JPEG / HEIC)": "Folder or photos (RAW / JPEG / HEIC)",
    "Caminho para a pasta de fotografias": "Path to a folder containing photos",
    "Caminho da pasta de destino": "Destination folder path",
    "Pasta": "Folder",
    "Fotografias (Pictures)": "Pictures",
    "Ambiente de Trabalho (Desktop)": "Desktop",
    "Transferências (Downloads)": "Downloads",
    "Pasta Pessoal (Home)": "Home",
    "Documentos": "Documents",
    "Fotos": "Photos",
    "Explorar": "Browse",
    "Selecionado(s) ficheiro(s): {count}": "Selected files: {count}",
    "{count} fotos": "{count} photos",
    "A verificar caminho…": "Checking path…",
    "Escolher Pasta de Fotografias": "Choose photo folder",
    "Selecionar Fotografias": "Select photos",
    "Selecionar Pasta de Destino": "Choose destination folder",
    "Escolher Pasta de Destino": "Choose destination folder",
    "Não foi possível escolher a pasta.": "Could not choose the folder.",
    "Não foi possível resolver os caminhos das fotografias selecionadas.": "Could not resolve the selected photo paths.",
    "Não foi possível selecionar fotografias.": "Could not select photos.",
    "Arrastar ficheiros está disponível na aplicação de computador.": "File drag-and-drop is available in the desktop app.",
    "Não foi possível obter o caminho dos itens arrastados.": "Could not get the paths of the dropped items.",
    "Não foi possível ler os itens arrastados.": "Could not read the dropped items.",
    "Não foi possível analisar a pasta.": "Could not inspect the folder.",
    "Não foi possível explorar pastas.": "Could not browse folders.",
    "Seleciona ou escreve o caminho da pasta com fotografias.": "Select or enter the path to a folder containing photos.",
    "Erro ao criar álbum.": "Could not create the album.",
    "Acima": "Up",
    "A carregar pastas…": "Loading folders…",
    "Sem subpastas nesta localização.": "No subfolders in this location.",
    "Escolher": "Choose",
    "Nome do Álbum": "Album name",
    "Automático (nome da pasta)": "Automatic (folder name)",
    "Perfil de Sessão (Critério IA)": "Session profile (AI criteria)",
    "Modo de Culling": "Culling mode",
    "Nível de Agressividade": "Aggressiveness",
    "Automated AI Culling": "Automated AI culling",
    "AI-Assisted Culling": "AI-assisted culling",
    "Manual Culling": "Manual culling",
    "Confiança IA: {percent}%": "AI confidence: {percent}%",
    "IA: {status}": "AI: {status}",
    "Sugestão IA: {status}": "AI suggestion: {status}",
    "A rever": "Needs review",
    "Reanalisar": "Reanalyze",
    "A reanalisar...": "Reanalyzing...",
    "Reanalisar todas as fotografias do álbum": "Reanalyze all photos in the album",
    "Reanalisar todas as fotografias e atualizar cenas e rostos?": "Reanalyze all photos and refresh scene and face analysis?",
    "A reanálise falhou.": "Reanalysis failed.",
    "Ensinar a IA": "Teach the AI",
    "As correções ficam neste computador e ajudam a sugerir correções em fotos semelhantes.": "Corrections stay on this computer and help suggest changes for similar photos.",
    "Categoria correta da foto": "Correct photo category",
    "Usar deteção IA: {category}": "Use AI detection: {category}",
    "Aprendido de fotos corrigidas: {category} · similaridade {percent}%": "Learned from corrected photos: {category} · {percent}% similarity",
    "Aplicar sugestão": "Apply suggestion",
    "Há pessoas ou rostos nesta foto?": "Are there people or faces in this photo?",
    "Não há": "No",
    "Sim, há": "Yes",
    "Voltar à deteção IA": "Use AI detection",
    "Fotos corrigidas semelhantes indicam: {presence} · similaridade {percent}%": "Similar corrected photos suggest: {presence} · {percent}% similarity",
    "As deteções de rosto nesta foto serão ignoradas na triagem.": "Face detections in this photo will be ignored during culling.",
    "Não foi possível guardar a correção.": "Could not save the correction.",
    "IA detetou: {category}": "AI detected: {category}",
    "Pontuação relativa do modelo; não é uma probabilidade calibrada.": "Relative model score; not a calibrated probability.",
    "A IA analisa, agrupa duplicados e seleciona automaticamente as melhores fotos.": "AI analyzes, groups duplicates, and automatically selects the best photos.",
    "Agrupa duplicados e mostra scores/alertas da IA para tu decidires rápido.": "Groups duplicates and shows AI scores and alerts so you can decide quickly.",
    "Importação rápida para triagem manual com atalhos de teclado.": "Quick import for manual culling with keyboard shortcuts.",
    "Automático (Deteção de Cena)": "Automatic (scene detection)",
    "Portrait / Retrato": "Portrait",
    "Casamento / Eventos": "Wedding / events",
    "Landscape / Arquitetura": "Landscape / architecture",
    "Desporto / Ação": "Sports / action",
    "Produto / Detalhes": "Product / details",
    "Adapta critérios foto a foto": "Adapts criteria for each photo",
    "Prioridade máxima a olhos e expressão": "Prioritizes eyes and expression",
    "Consenso de grupo + momentos": "Group consensus and moments",
    "Nitidez global + gama dinâmica": "Overall sharpness and dynamic range",
    "Foco no sujeito + rajadas longas": "Subject focus and long bursts",
    "Foco no plano principal + exposição": "Main subject focus and exposure",
    "Conservador": "Conservative",
    "Equilibrado": "Balanced",
    "Agressivo": "Aggressive",
    "Mantém variações e até 2/grupo": "Keeps variations and up to 2 per group",
    "Padrão recomendado (1 melhor/grupo)": "Recommended (best 1 per group)",
    "Entrega enxuta, exige foco alto": "Fewer keepers; requires strong focus",
    "Incluir subpastas": "Include subfolders",
    "Agrupar pares RAW + JPEG": "Group RAW + JPEG pairs",
    "Agrupar pares RAW + JPEG juntos": "Group RAW + JPEG pairs",
    "A iniciar...": "Starting...",
    "Importar e Iniciar Culling IA": "Import and start AI culling",
    "Ajustar Regras de Culling IA (Instantâneo)": "Adjust AI culling rules (instant)",
    "Presets de Agressividade": "Aggressiveness presets",
    "Sensibilidade de Duplicados (Similaridade)": "Duplicate sensitivity (similarity)",
    "Valores mais baixos agrupam mais fotos parecidas no mesmo stack.": "Lower values group more similar photos into the same stack.",
    "Janela Temporal de Rajadas (EXIF)": "Burst time window (EXIF)",
    "Tolerância a Olhos Fechados (Blink Threshold)": "Closed-eye tolerance (blink threshold)",
    "Mais baixo = mais rigoroso a rejeitar qualquer piscar de olhos.": "Lower means stricter rejection of blinking.",
    "Nitidez Mínima Exigida": "Minimum required sharpness",
    "Foco dos Olhos": "Eye focus",
    "Rejeita fotos de pessoas quando os olhos detetados estão abaixo deste limite.":
      "Rejects photos of people when detected eyes are below this threshold.",
    "Selecionar apenas fotos com olhos de pessoas detetados":
      "Select only photos with people's eyes detected",
    "Máx. Selecionadas / Stack": "Max keepers per stack",
    "Manter fotos únicas mesmo suaves": "Keep single photos even if soft",
    "A recalcular...": "Recalculating...",
    "Aplicar Re-Cull Instantâneo": "Apply instant recull",
    "Exportar Culling & Metadados XMP": "Export culling & XMP metadata",
    "Ação de Exportação": "Export action",
    "Gravar XMP": "Write XMP",
    "Para Lightroom / Capture One na pasta original": "For Lightroom / Capture One in the original folder",
    "Copiar Selecionadas": "Copy selected",
    "Copia as fotos escolhidas + XMP para nova pasta": "Copy the chosen photos + XMP to a new folder",
    "Mover Selecionadas": "Move selected",
    "Move as fotos escolhidas + XMP para pasta final": "Move the chosen photos + XMP to the destination folder",
    "Pasta de Destino": "Destination folder",
    "Preservar estrutura de subpastas da origem": "Preserve source subfolder structure",
    "Mantém no destino os caminhos relativos à pasta de origem; desativado, exporta tudo numa só pasta.":
      "Keeps each file's path relative to the album source folder; off exports everything into one flat folder.",
    "Procurar": "Browse",
    "Quais fotos incluir?": "Which photos should be included?",
    "Selecionadas IA + Picks Manuais ({count} fotos)": "AI keepers + manual picks ({count} photos)",
    "Seleção atual (filtros da esquerda) ({count} fotos)": "Current selection (filters on the left) ({count} photos)",
    "Apenas Picks manuais ({count} fotos)": "Manual picks only ({count} photos)",
    "Todas as rejeitadas ({count} fotos)": "All rejected ({count} photos)",
    "Apenas rejeitadas manualmente ({count} fotos)": "Manual rejects only ({count} photos)",
    "Apenas duplicados ({count} fotos)": "Duplicates only ({count} photos)",
    "Apenas fotos com ≥ 1 Estrela ({count} fotos)": "Photos with at least 1 star ({count} photos)",
    "Todas as fotos do álbum ({count} fotos)": "All photos in the album ({count} photos)",
    "Nenhuma foto nesta seleção.": "No photos in this selection.",
    "Apenas fotos com ≥ 1 Estrela": "Photos with at least 1 star",
    "Gravar etiquetas XMP para todo o álbum (Verde = Selecionada, Amarelo = Duplicado, Vermelho = Rejeitada)":
      "Write XMP labels for the whole album (green = keeper, yellow = duplicate, red = rejected)",
    "Incluir ficheiros RAW emparelhados (RAW+JPEG)": "Include paired RAW files (RAW+JPEG)",
    "A exportação terminou, mas não foi possível atualizar a vista do álbum.": "Export finished, but the album view could not be refreshed.",
    "Erro ao exportar.": "Export failed.",
    "Exportação concluída com sucesso!": "Export completed successfully!",
    "{selected} selecionadas · {xmp} sidecars .xmp gravados": "{selected} selected · {xmp} .xmp sidecars written",
    "{count} ficheiros transferidos": "{count} files transferred",
    "XMP não escrito para fotografia fora da seleção (ficheiro em falta): {path}":
      "XMP not written for a photo outside the selection (missing file): {path}",
    "XMP não escrito para fotografia fora da seleção (XMP inválido): {path}":
      "XMP not written for a photo outside the selection (invalid XMP): {path}",
    "XMP não escrito para fotografia fora da seleção (XMP ilegível): {path}":
      "XMP not written for a photo outside the selection (unreadable XMP): {path}",
    "XMP não escrito para fotografia fora da seleção (falha ao gravar): {path}":
      "XMP not written for a photo outside the selection (write failed): {path}",
    "XMP mantido da fotografia selecionada; ignorado conflito fora da seleção: {path}":
      "Kept the selected photo's XMP; ignored a conflict outside the selection: {path}",
    "Não foi possível remover a origem {path}: {detail}":
      "Could not remove the source {path}: {detail}",
    "e mais {count} avisos": "and {count} more warnings",
    "Abrir no Lightroom Classic": "Open in Lightroom Classic",
    "Abrir no Capture One": "Open in Capture One",
    "Abrir no Finder": "Show in file manager",
    "Fechar": "Close",
    "Tema": "Theme",
    "Desfeito.": "Undone.",
    "Refeito.": "Redone.",
    "Avanço automático ligado (A).": "Auto-advance on (A).",
    "Avanço automático desligado (A).": "Auto-advance off (A).",
    "A exportar...": "Exporting...",
    "Executar Exportação": "Export",
    "Selecionada": "Keeper",
    "Duplicado": "Duplicate",
    "Acidental": "Accidental",
    "A analisar": "Pending",
    "Nenhuma fotografia compatível encontrada.": "No compatible photos found.",
    "Nenhuma fotografia compatível (RAW/JPEG/HEIC/PNG) encontrada nesta pasta.": "No compatible photos (RAW/JPEG/HEIC/PNG) found in this folder.",
    "Pasta não encontrada. Verifica o caminho ou usa 'Escolher Pasta'.": "Folder not found. Check the path or use 'Choose folder'.",
    "Pasta não encontrada: {path}. Usa o botão 'Escolher Pasta' ou verifica a barra '/' inicial.": "Folder not found: {path}. Use 'Choose folder' or check for the leading '/'.",
    "Nenhuma fotografia compatível (RAW/JPEG/HEIC/PNG) encontrada em {path}{hint}.": "No compatible photos (RAW/JPEG/HEIC/PNG) found in {path}{hint}.",
    " (experimenta ativar 'Incluir subpastas')": " (try enabling 'Include subfolders')",
    "O ficheiro selecionado não é uma fotografia compatível: {file}": "The selected file is not a compatible photo: {file}",
    "Falha na análise de {failed} de {total} fotografias.": "Analysis failed for {failed} of {total} photos.",
    "Nenhuma fotografia compatível nos ficheiros selecionados.": "No compatible photos in the selected files.",
    "O ficheiro selecionado não tem um formato de imagem compatível.": "The selected file is not a supported image format.",
    "0 fotos na raiz, mas existem {count} fotos em subpastas. Ativa 'Incluir subpastas'.": "No photos in the root, but {count} photos were found in subfolders. Enable 'Include subfolders'.",
    "{count} fotografia(s) pronta(s) a importar ({raw} RAW · {standard} JPEG/HEIC/PNG).": "{count} photo(s) ready to import ({raw} RAW · {standard} JPEG/HEIC/PNG).",
    "{count} fotografia(s) selecionada(s).": "{count} photo(s) selected.",
    "Ficheiro detetado ({file}). Será importado da pasta {folder}.": "File detected ({file}). It will be imported from folder {folder}.",
    "Foto acidental ou sem detalhe útil detetada": "Accidental photo or no useful detail detected",
    "Olhos fechados ou a piscar detetados": "Closed or blinking eyes detected",
    "Pessoa/rosto fora de foco ({actual} < {threshold})": "Person/face out of focus ({actual} < {threshold})",
    "Nitidez insuficiente ({actual} < {threshold})": "Insufficient sharpness ({actual} < {threshold})",
    "Exposição crítica ({actual}/100)": "Critical exposure ({actual}/100)",
    "Modo Manual · Score {score}/100 ({category})": "Manual mode · Score {score}/100 ({category})",
    "Selecionada · Score {score}/100 ({category})": "Selected · Score {score}/100 ({category})",
    "Melhor do Stack #{id} ({count} fotos) · Score {score}/100 ({category})": "Best in stack #{id} ({count} photos) · Score {score}/100 ({category})",
    " · Stack #{id}": " · Stack #{id}",
    "Duplicado no Stack #{id} · Vencedora: {name} ({winner} vs {score})": "Duplicate in stack #{id} · Winner: {name} ({winner} vs {score})",
    "Todas as Fotografias": "All photos",
    "portrait": "Portrait",
    "wedding_event": "Wedding / event",
    "landscape": "Landscape",
    "sports_action": "Sports / action",
    "product": "Product",
    "accidental": "Accidental",
    "conservative": "Conservative",
    "balanced": "Balanced",
    "aggressive": "Aggressive",
    "auto": "Automatic",
    "Stack #{id} ({count} fotos)": "Stack #{id} ({count} photos)",
    "none": "None",
    "red": "Red",
    "yellow": "Yellow",
    "green": "Green",
    "blue": "Blue",
    "purple": "Purple",
    "Apagar o álbum \u201c{name}\u201d?": "Delete the album \u201c{name}\u201d?",
    "Serão apagados o álbum, as classificações e a análise de {count} fotografias. Os ficheiros originais permanecem no disco e não são alterados.":
      "The album, ratings, and analysis for {count} photos will be deleted. Original files stay on disk and are not modified.",
    "A apagar...": "Deleting...",
    "Não foi possível guardar a alteração. A fotografia voltou ao estado anterior.":
      "Could not save the change. The photo was restored to its previous state.",
  },
  fr: {
    "Language": "Langue",
    "System default": "Langue du système",
    "Preferências": "Préférences",
    "Geral": "Général",
    "Culling por defeito": "Tri par défaut",
    "Workflow": "Flux de travail",
    "Privacidade e armazenamento": "Confidentialité et stockage",
    "Aplicação externa": "Application externe",
    "Reabrir o último álbum": "Rouvrir le dernier album",
    "Confirmar antes de enviar ficheiros para a Lixeira": "Confirmer avant d’envoyer les fichiers dans la Corbeille",
    "Verificar atualizações manualmente": "Vérifier les mises à jour manuellement",
    "Abrir CullStudio ao iniciar sessão": "Ouvrir CullStudio à la connexion",
    "Mostrar informações técnicas nas Preferências": "Afficher les informations techniques dans les Préférences",
    "Abrir pasta de dados": "Ouvrir le dossier de données",
    "Limpar cache de miniaturas": "Effacer le cache des miniatures",
    "Cache limpa": "Cache effacé",
    "Incluir subpastas ao criar um álbum": "Inclure les sous-dossiers lors de la création d’un album",
    "Preservar estrutura de subpastas ao exportar": "Préserver l’arborescence des sous-dossiers lors de l’exportation",
    "Incluir RAW emparelhados nas operações": "Inclure les fichiers RAW associés aux opérations",
    "O processamento, o catálogo e as correções permanecem neste computador. Nenhuma fotografia é enviada para a cloud.":
      "Le traitement, le catalogue et les corrections restent sur cet ordinateur. Aucun fichier photo n’est envoyé dans le cloud.",
    "Versão {version} · {platform}/{arch}": "Version {version} · {platform}/{arch}",
    "Restaurar padrões": "Rétablir les valeurs",
    "Guardar": "Enregistrer",
    "CullStudio · Triagem de fotografias com IA": "CullStudio · Tri de photos par IA",
    "Apple Silicon MPS": "Apple Silicon MPS",
    "CPU Vision": "Traitement CPU",
    "MediaPipe Ready": "MediaPipe prêt",
    "Fallback/Auto": "Secours / automatique",
    "Scene AI unavailable — basic mode": "IA de scène indisponible — mode basique",
    "A preparar modelos...": "Préparation des modèles...",
    "Pré-carregar IA": "Précharger l’IA",
    "Novo Álbum": "Nouvel album",
    "Arrasta uma pasta ou fotografias, ou clica para importar": "Glissez un dossier ou des photos ici, ou cliquez pour importer",
    "Suporta RAW (CR2, CR3, NEF, ARW, RAF, ORF, DNG), JPEG, HEIC e PNG · Agrupamento automático de pares RAW+JPEG":
      "Formats RAW (CR2, CR3, NEF, ARW, RAF, ORF, DNG), JPEG, HEIC et PNG · Association automatique des paires RAW+JPEG",
    "Álbuns Recentes ({count})": "Albums récents ({count})",
    "Ainda não criaste nenhum álbum. Clica em Novo Álbum para começar o teu primeiro culling com IA.":
      "Vous n’avez pas encore créé d’album. Cliquez sur Nouvel album pour commencer votre premier tri avec l’IA.",
    "Cancelar análise": "Annuler l’analyse",
    "Cancelar": "Annuler",
    "Apagar álbum": "Supprimer l’album",
    "Remover ({count})": "Retirer ({count})",
    "Remover fotografias correspondentes aos filtros atuais do álbum":
      "Retirer de cet album les photos correspondant aux filtres actuels",
    "Aplica um filtro antes de remover fotografias": "Appliquez un filtre avant de retirer des photos",
    "Remover fotografias do álbum?": "Retirer les photos de l’album ?",
    "Serão removidas {count} fotografias do álbum do CullStudio. Os ficheiros originais permanecem no disco; só são removidas as entradas do álbum, incluindo classificações e análise.":
      "{count} photos seront retirées de cet album CullStudio. Les fichiers originaux restent sur le disque ; seules les entrées de l’album, leurs notes et leur analyse sont supprimées.",
    "A remover...": "Suppression...",
    "Remover do álbum": "Retirer de l’album",
    "{count} fotografias removidas do álbum. Os ficheiros originais permanecem no disco.":
      "{count} photos retirées de l’album. Les fichiers originaux restent sur le disque.",
    "Serão removidas {count} fotografias do álbum e os ficheiros originais enviados para a Lixeira do sistema, incluindo RAW emparelhados. Podes restaurá-los a partir da Lixeira.":
      "{count} photos seront retirées de l’album et les fichiers originaux, y compris les RAW associés, seront déplacés dans la Corbeille. Vous pourrez les restaurer depuis celle-ci.",
    "Enviar também os ficheiros originais para a Lixeira": "Envoyer aussi les fichiers originaux dans la Corbeille",
    "Os ficheiros também usados por outras fotografias do catálogo não podem ser enviados para a Lixeira. Remove primeiro essas entradas ou desmarca esta opção.":
      "Les fichiers également utilisés par d’autres photos du catalogue ne peuvent pas être envoyés dans la Corbeille. Retirez d’abord ces entrées ou décochez cette option.",
    "Enviar para a Lixeira e remover do álbum": "Envoyer dans la Corbeille et retirer de l’album",
    "{count} fotografias removidas; {files} ficheiros originais enviados para a Lixeira.":
      "{count} photos retirées ; {files} fichiers originaux déplacés dans la Corbeille.",
    "Alguns ficheiros não foram enviados para a Lixeira; verifica estes caminhos: {paths}":
      "Certains fichiers n’ont pas pu être déplacés dans la Corbeille ; vérifiez ces chemins : {paths}",
    "Não foi possível remover as fotografias do álbum.": "Impossible de retirer les photos de l’album.",
    "Não é possível remover fotografias enquanto o álbum está a ser analisado.":
      "Impossible de retirer des photos pendant l’analyse de l’album.",
    "Uma ou mais fotografias não pertencem a este álbum.":
      "Une ou plusieurs photos n’appartiennent pas à cet album.",
    "Alguns ficheiros também são usados por outras fotografias do catálogo.":
      "Certains fichiers sont également utilisés par d’autres photos du catalogue.",
    "Seleciona pelo menos uma fotografia para remover.": "Sélectionnez au moins une photo à retirer.",
    "Não foi possível cancelar a análise.": "Impossible d’annuler l’analyse.",
    "Não foi possível apagar o álbum.": "Impossible de supprimer l’album.",
    "Não foi possível ligar ao backend. A tentar novamente…": "Impossible de joindre le backend. Nouvel essai…",
    "Tentar novamente": "Réessayer",
    "Análise cancelada pelo utilizador.": "Analyse annulée par l’utilisateur.",
    "A análise deste álbum ainda está em curso.": "L’analyse de cet album est toujours en cours.",
    "O processamento ainda está a terminar. Tenta apagar o álbum novamente.": "Le traitement se termine encore. Réessayez de supprimer l’album.",
    "O processamento ainda está a terminar. Tenta cancelar novamente.": "Le traitement se termine encore. Réessayez d’annuler.",
    "Nenhuma fotografia compatível encontrada nos ficheiros selecionados.": "Aucune photo compatible dans les fichiers sélectionnés.",
    "A indexar...": "Indexation...",
    "A analisar com IA...": "Analyse par IA...",
    "Erro: {message}": "Erreur : {message}",
    "Análise cancelada · {analyzed}/{total} fotos analisadas": "Analyse annulée · {analyzed}/{total} photos analysées",
    "Selecionadas": "Sélectionnées",
    "Duplicados": "Doublons",
    "Total": "Total",
    "A aguardar análise...": "En attente d’analyse...",
    "A carregar álbum...": "Chargement de l’album...",
    "Álbuns": "Albums",
    "{selected} selecionadas · {total} fotos ·": "{selected} sélectionnées · {total} photos ·",
    "IA {analyzed}/{total} ({percent}%)": "IA {analyzed}/{total} ({percent} %)",
    "Grelha": "Grille",
    "Lupa": "Loupe",
    "Comparar": "Comparer",
    "Agrupar/Desagrupar Stacks de Duplicados": "Réduire/développer les piles de doublons",
    "Stacks Agrupados": "Piles réduites",
    "Tudo Expandido": "Tout développer",
    "Tamanho das miniaturas": "Taille des vignettes",
    "Atalhos de Teclado": "Raccourcis clavier",
    "Atalhos Profissionais": "Raccourcis clavier",
    "Navegar fotos": "Naviguer dans les photos",
    "Pick / Reject / Limpar": "Garder / rejeter / effacer",
    "Estrelas / Limpar": "Étoiles / effacer",
    "Vermelho / Amarelo / Verde / Azul": "Rouge / jaune / vert / bleu",
    "Grelha / Lupa": "Grille / loupe",
    "Comparar lado a lado": "Comparer côte à côte",
    "Zoom 100% nos Olhos (Lupa)": "Zoom des yeux à 100 % (loupe)",
    "Expandir / Colapsar Stack": "Développer / réduire la pile",
    "Regras IA": "Paramètres IA",
    "Exportar / XMP": "Exporter / XMP",
    "Todas as Fotos": "Toutes les photos",
    "Selecionadas (Key)": "Sélectionnées (à garder)",
    "Todas as Rejeitadas": "Toutes les photos rejetées",
    "Fotos para comparar: {count}/{max}": "Photos à comparer : {count}/{max}",
    "Limpar seleção": "Effacer la sélection",
    "Comparar selecionadas": "Comparer la sélection",
    "Remover selecionadas ({count})": "Supprimer la sélection ({count})",
    "Selecionar para comparar": "Sélectionner pour comparer",
    "Remover da seleção para comparar": "Retirer de la sélection de comparaison",
    "Limite de 10 fotos para comparação": "Limite de 10 photos par comparaison",
    "Desfocadas": "Floues",
    "Olhos Fechados": "Yeux fermés",
    "Má Exposição": "Mauvaise exposition",
    "Acidentais": "Accidentelles",
    "Procurar ficheiro...": "Rechercher des fichiers...",
    "Ordenar por": "Trier par",
    "Hora de Captura": "Date de prise de vue",
    "Score IA (Maior primeiro)": "Score IA (décroissant)",
    "Nitidez (Maior primeiro)": "Netteté (décroissante)",
    "Nome do Ficheiro": "Nom du fichier",
    "Classificação IA": "Évaluation IA",
    "Limpar filtros": "Effacer les filtres",
    "Flags Manuais": "Marquages manuels",
    "Todas": "Toutes",
    "Classificação por estrelas": "Note en étoiles",
    "Etiqueta de Cor": "Étiquette couleur",
    "Apenas com rostos": "Visages uniquement",
    "Categoria Detetada": "Catégorie détectée",
    "Cenas detetadas": "Scènes détectées",
    "Rostos detetados": "Visages détectés",
    "Rosto anterior": "Visage précédent",
    "Rosto seguinte": "Visage suivant",
    "Mostrar fotos desta cena": "Afficher les photos de cette scène",
    "Abrir fotografia": "Ouvrir la photo",
    "Sem rostos detetados nos resultados atuais.": "Aucun visage détecté dans les résultats actuels.",
    "Todas as Categorias": "Toutes les catégories",
    "Objetiva (EXIF)": "Objectif (EXIF)",
    "Todas as Objetivas": "Tous les objectifs",
    "Nenhuma fotografia corresponde aos filtros atuais.": "Aucune photo ne correspond aux filtres actuels.",
    "A carregar...": "Chargement...",
    "Key Photo do Stack": "Photo principale de la pile",
    "Colapsar stack": "Réduire la pile",
    "Expandir stack": "Développer la pile",
    "Olhos fechados detetados": "Yeux fermés détectés",
    "Pick (P)": "Garder (P)",
    "Reject (X)": "Rejeter (X)",
    "Comparar Stack (C)": "Comparer la pile (C)",
    "Seleciona uma fotografia para inspecionar métricas IA, olhos e EXIF.":
      "Sélectionnez une photo pour inspecter les métriques IA, les yeux et les données EXIF.",
    "Score": "Score",
    "Face & Eye Loupe": "Loupe visage et yeux",
    "Sem rostos detetados (critério de paisagem/cena aplicado).": "Aucun visage détecté (critères de scène appliqués).",
    "Rosto {number}": "Visage {number}",
    "Olho Esq": "Œil gauche",
    "Olho Dir": "Œil droit",
    "Esq:": "Gauche :",
    "Dir:": "Droite :",
    "Olhos Abertos": "Yeux ouverts",
    "Foco": "Mise au point",
    "Métricas Técnicas IA": "Métriques techniques IA",
    "Nitidez nos Olhos": "Netteté des yeux",
    "Expressão / Sorriso": "Expression / sourire",
    "Nitidez Sujeito": "Netteté du sujet",
    "Nitidez Global": "Netteté globale",
    "Exposição": "Exposition",
    "Composição": "Composition",
    "Decisão Manual": "Décision manuelle",
    "Limpar (U)": "Effacer (U)",
    "Estrelas (1–5):": "Étoiles (1–5) :",
    "Cor (6–9):": "Couleur (6–9) :",
    "EXIF & Ficheiro": "EXIF et fichier",
    "Ficheiro": "Fichier",
    "Resolução": "Résolution",
    "Câmara": "Appareil photo",
    "Objetiva": "Objectif",
    "Definições": "Paramètres",
    "Captura": "Prise de vue",
    "RAW emparelhado:": "RAW associé :",
    "Mostrar no Finder": "Afficher dans le gestionnaire de fichiers",
    "Seleciona um stack ou 2–10 fotos para comparar lado a lado.": "Sélectionnez une pile ou 2 à 10 photos pour les comparer côte à côte.",
    "Comparação Sincronizada ({count} fotos)": "Comparaison synchronisée ({count} photos)",
    "· Arrasta qualquer painel para mover todas em simultâneo": "· Faites glisser une image pour déplacer toutes les images ensemble",
    "Repor zoom sincronizado": "Réinitialiser le zoom synchronisé",
    "Top IA": "Meilleure IA",
    "Eleger (Pick)": "Garder (Pick)",
    "Remover da comparação": "Retirer de la comparaison",
    "Seleciona uma fotografia para abrir na Lupa.": "Sélectionnez une photo pour l’ouvrir dans la loupe.",
    "Zoom nos olhos / 100% (Z)": "Zoom des yeux / 100 % (Z)",
    "Zoom Olhos (Z)": "Zoom des yeux (Z)",
    "Repor zoom": "Réinitialiser le zoom",
    "Novo Álbum de Culling": "Nouvel album de tri",
    "Pasta ou fotografias (RAW / JPEG / HEIC)": "Dossier ou photos (RAW / JPEG / HEIC)",
    "Caminho para a pasta de fotografias": "Chemin d’un dossier contenant des photos",
    "Caminho da pasta de destino": "Chemin du dossier de destination",
    "Pasta": "Dossier",
    "Fotografias (Pictures)": "Photos",
    "Ambiente de Trabalho (Desktop)": "Bureau",
    "Transferências (Downloads)": "Téléchargements",
    "Pasta Pessoal (Home)": "Accueil",
    "Documentos": "Documents",
    "Fotos": "Photos",
    "Explorar": "Parcourir",
    "Selecionado(s) ficheiro(s): {count}": "Fichiers sélectionnés : {count}",
    "{count} fotos": "{count} photos",
    "A verificar caminho…": "Vérification du chemin…",
    "Escolher Pasta de Fotografias": "Choisir le dossier de photos",
    "Selecionar Fotografias": "Sélectionner des photos",
    "Selecionar Pasta de Destino": "Choisir le dossier de destination",
    "Escolher Pasta de Destino": "Choisir le dossier de destination",
    "Não foi possível escolher a pasta.": "Impossible de sélectionner le dossier.",
    "Não foi possível resolver os caminhos das fotografias selecionadas.": "Impossible de résoudre les chemins des photos sélectionnées.",
    "Não foi possível selecionar fotografias.": "Impossible de sélectionner les photos.",
    "Arrastar ficheiros está disponível na aplicação de computador.": "Le glisser-déposer est disponible dans l’application de bureau.",
    "Não foi possível obter o caminho dos itens arrastados.": "Impossible d’obtenir les chemins des éléments déposés.",
    "Não foi possível ler os itens arrastados.": "Impossible de lire les éléments déposés.",
    "Não foi possível analisar a pasta.": "Impossible d’analyser le dossier.",
    "Não foi possível explorar pastas.": "Impossible de parcourir les dossiers.",
    "Seleciona ou escreve o caminho da pasta com fotografias.": "Sélectionnez ou saisissez le chemin d’un dossier contenant des photos.",
    "Erro ao criar álbum.": "Impossible de créer l’album.",
    "Acima": "Précédent",
    "A carregar pastas…": "Chargement des dossiers…",
    "Sem subpastas nesta localização.": "Aucun sous-dossier à cet emplacement.",
    "Escolher": "Choisir",
    "Nome do Álbum": "Nom de l’album",
    "Automático (nome da pasta)": "Automatique (nom du dossier)",
    "Perfil de Sessão (Critério IA)": "Profil de session (critères IA)",
    "Modo de Culling": "Mode de tri",
    "Nível de Agressividade": "Niveau d’agressivité",
    "Automated AI Culling": "Tri automatique par IA",
    "AI-Assisted Culling": "Tri assisté par IA",
    "Manual Culling": "Tri manuel",
    "Confiança IA: {percent}%": "Confiance IA : {percent} %",
    "IA: {status}": "IA : {status}",
    "Sugestão IA: {status}": "Suggestion IA : {status}",
    "A rever": "À vérifier",
    "Reanalisar": "Réanalyser",
    "A reanalisar...": "Réanalyse en cours...",
    "Reanalisar todas as fotografias do álbum": "Réanalyser toutes les photos de l’album",
    "Reanalisar todas as fotografias e atualizar cenas e rostos?": "Réanalyser toutes les photos et actualiser les scènes et les visages ?",
    "A reanálise falhou.": "Échec de la réanalyse.",
    "Ensinar a IA": "Apprendre à l’IA",
    "As correções ficam neste computador e ajudam a sugerir correções em fotos semelhantes.": "Les corrections restent sur cet ordinateur et aident à suggérer des changements pour les photos similaires.",
    "Categoria correta da foto": "Catégorie correcte de la photo",
    "Usar deteção IA: {category}": "Utiliser la détection IA : {category}",
    "Aprendido de fotos corrigidas: {category} · similaridade {percent}%": "Appris à partir de photos corrigées : {category} · similarité de {percent} %",
    "Aplicar sugestão": "Appliquer la suggestion",
    "Há pessoas ou rostos nesta foto?": "Y a-t-il des personnes ou des visages sur cette photo ?",
    "Não há": "Non",
    "Sim, há": "Oui",
    "Voltar à deteção IA": "Utiliser la détection IA",
    "Fotos corrigidas semelhantes indicam: {presence} · similaridade {percent}%": "Des photos corrigées similaires suggèrent : {presence} · similarité de {percent} %",
    "As deteções de rosto nesta foto serão ignoradas na triagem.": "Les visages détectés sur cette photo seront ignorés lors du tri.",
    "Não foi possível guardar a correção.": "Impossible d’enregistrer la correction.",
    "IA detetou: {category}": "Détection IA : {category}",
    "Pontuação relativa do modelo; não é uma probabilidade calibrada.": "Score relatif du modèle ; ce n’est pas une probabilité calibrée.",
    "A IA analisa, agrupa duplicados e seleciona automaticamente as melhores fotos.": "L’IA analyse, regroupe les doublons et sélectionne automatiquement les meilleures photos.",
    "Agrupa duplicados e mostra scores/alertas da IA para tu decidires rápido.": "Regroupe les doublons et affiche les scores et alertes IA pour vous aider à décider.",
    "Importação rápida para triagem manual com atalhos de teclado.": "Importation rapide pour un tri manuel avec des raccourcis clavier.",
    "Automático (Deteção de Cena)": "Automatique (détection de scène)",
    "Portrait / Retrato": "Portrait",
    "Casamento / Eventos": "Mariage / événements",
    "Landscape / Arquitetura": "Paysage / architecture",
    "Desporto / Ação": "Sport / action",
    "Produto / Detalhes": "Produit / détails",
    "Adapta critérios foto a foto": "Adapte les critères à chaque photo",
    "Prioridade máxima a olhos e expressão": "Priorité aux yeux et à l’expression",
    "Consenso de grupo + momentos": "Cohérence du groupe et moments clés",
    "Nitidez global + gama dinâmica": "Netteté globale et plage dynamique",
    "Foco no sujeito + rajadas longas": "Mise au point du sujet et rafales longues",
    "Foco no plano principal + exposição": "Mise au point sur le sujet principal et exposition",
    "Conservador": "Conservateur",
    "Equilibrado": "Équilibré",
    "Agressivo": "Agressif",
    "Mantém variações e até 2/grupo": "Conserve des variantes, jusqu’à 2 par groupe",
    "Padrão recomendado (1 melhor/grupo)": "Recommandé (meilleure photo du groupe)",
    "Entrega enxuta, exige foco alto": "Sélection stricte, exige une mise au point nette",
    "Incluir subpastas": "Inclure les sous-dossiers",
    "Agrupar pares RAW + JPEG": "Regrouper les paires RAW + JPEG",
    "Agrupar pares RAW + JPEG juntos": "Regrouper les paires RAW + JPEG",
    "A iniciar...": "Démarrage...",
    "Importar e Iniciar Culling IA": "Importer et lancer le tri IA",
    "Ajustar Regras de Culling IA (Instantâneo)": "Ajuster les règles de tri IA (instantané)",
    "Presets de Agressividade": "Préréglages d’agressivité",
    "Sensibilidade de Duplicados (Similaridade)": "Sensibilité aux doublons (similarité)",
    "Valores mais baixos agrupam mais fotos parecidas no mesmo stack.": "Une valeur plus basse regroupe davantage de photos similaires.",
    "Janela Temporal de Rajadas (EXIF)": "Intervalle des rafales (EXIF)",
    "Tolerância a Olhos Fechados (Blink Threshold)": "Tolérance aux yeux fermés",
    "Mais baixo = mais rigoroso a rejeitar qualquer piscar de olhos.": "Une valeur plus basse rejette plus strictement les clignements.",
    "Nitidez Mínima Exigida": "Netteté minimale requise",
    "Foco dos Olhos": "Mise au point des yeux",
    "Rejeita fotos de pessoas quando os olhos detetados estão abaixo deste limite.":
      "Rejette les photos de personnes dont les yeux détectés sont sous ce seuil.",
    "Selecionar apenas fotos com olhos de pessoas detetados":
      "Sélectionner uniquement les photos où les yeux des personnes sont détectés",
    "Máx. Selecionadas / Stack": "Nombre max. à garder par pile",
    "Manter fotos únicas mesmo suaves": "Garder les photos uniques même si elles sont floues",
    "A recalcular...": "Recalcul...",
    "Aplicar Re-Cull Instantâneo": "Appliquer le nouveau tri",
    "Exportar Culling & Metadados XMP": "Exporter le tri et les métadonnées XMP",
    "Ação de Exportação": "Action d’exportation",
    "Gravar XMP": "Écrire XMP",
    "Para Lightroom / Capture One na pasta original": "Pour Lightroom / Capture One dans le dossier d’origine",
    "Copiar Selecionadas": "Copier la sélection",
    "Copia as fotos escolhidas + XMP para nova pasta": "Copier les photos choisies et les XMP vers un nouveau dossier",
    "Mover Selecionadas": "Déplacer la sélection",
    "Move as fotos escolhidas + XMP para pasta final": "Déplacer les photos choisies et les XMP vers le dossier final",
    "Pasta de Destino": "Dossier de destination",
    "Preservar estrutura de subpastas da origem": "Préserver l’arborescence des sous-dossiers",
    "Mantém no destino os caminhos relativos à pasta de origem; desativado, exporta tudo numa só pasta.":
      "Conserve les chemins relatifs au dossier source de l’album ; désactivé, exporte tout dans un seul dossier.",
    "Procurar": "Parcourir",
    "Quais fotos incluir?": "Quelles photos inclure ?",
    "Selecionadas IA + Picks Manuais ({count} fotos)": "Photos retenues par l’IA + choix manuels ({count} photos)",
    "Seleção atual (filtros da esquerda) ({count} fotos)": "Sélection actuelle (filtres de gauche) ({count} photos)",
    "Apenas Picks manuais ({count} fotos)": "Choix manuels uniquement ({count} photos)",
    "Todas as rejeitadas ({count} fotos)": "Toutes les rejetées ({count} photos)",
    "Apenas rejeitadas manualmente ({count} fotos)": "Rejetées manuellement uniquement ({count} photos)",
    "Apenas duplicados ({count} fotos)": "Doublons uniquement ({count} photos)",
    "Apenas fotos com ≥ 1 Estrela ({count} fotos)": "Photos avec au moins 1 étoile ({count} photos)",
    "Todas as fotos do álbum ({count} fotos)": "Toutes les photos de l’album ({count} photos)",
    "Nenhuma foto nesta seleção.": "Aucune photo dans cette sélection.",
    "Apenas fotos com ≥ 1 Estrela": "Photos avec au moins 1 étoile",
    "Gravar etiquetas XMP para todo o álbum (Verde = Selecionada, Amarelo = Duplicado, Vermelho = Rejeitada)":
      "Écrire les étiquettes XMP pour tout l’album (vert = retenue, jaune = doublon, rouge = rejetée)",
    "Incluir ficheiros RAW emparelhados (RAW+JPEG)": "Inclure les fichiers RAW associés (RAW+JPEG)",
    "A exportação terminou, mas não foi possível atualizar a vista do álbum.": "L’exportation est terminée, mais l’affichage de l’album n’a pas pu être actualisé.",
    "Erro ao exportar.": "Échec de l’exportation.",
    "Exportação concluída com sucesso!": "Exportation terminée avec succès !",
    "{selected} selecionadas · {xmp} sidecars .xmp gravados": "{selected} sélectionnées · {xmp} fichiers XMP écrits",
    "{count} ficheiros transferidos": "{count} fichiers transférés",
    "XMP não escrito para fotografia fora da seleção (ficheiro em falta): {path}":
      "XMP non écrit pour une photo hors sélection (fichier manquant) : {path}",
    "XMP não escrito para fotografia fora da seleção (XMP inválido): {path}":
      "XMP non écrit pour une photo hors sélection (XMP invalide) : {path}",
    "XMP não escrito para fotografia fora da seleção (XMP ilegível): {path}":
      "XMP non écrit pour une photo hors sélection (XMP illisible) : {path}",
    "XMP não escrito para fotografia fora da seleção (falha ao gravar): {path}":
      "XMP non écrit pour une photo hors sélection (échec d’écriture) : {path}",
    "XMP mantido da fotografia selecionada; ignorado conflito fora da seleção: {path}":
      "XMP de la photo sélectionnée conservé ; conflit hors sélection ignoré : {path}",
    "Não foi possível remover a origem {path}: {detail}":
      "Impossible de supprimer la source {path} : {detail}",
    "e mais {count} avisos": "et {count} avertissements de plus",
    "Abrir no Lightroom Classic": "Ouvrir dans Lightroom Classic",
    "Abrir no Capture One": "Ouvrir dans Capture One",
    "Abrir no Finder": "Afficher dans le gestionnaire de fichiers",
    "Fechar": "Fermer",
    "Tema": "Thème",
    "Desfeito.": "Annulé.",
    "Refeito.": "Refait.",
    "Avanço automático ligado (A).": "Avance automatique activée (A).",
    "Avanço automático desligado (A).": "Avance automatique désactivée (A).",
    "A exportar...": "Exportation...",
    "Executar Exportação": "Exporter",
    "Selecionada": "Retenue",
    "Duplicado": "Doublon",
    "Acidental": "Accidentelle",
    "A analisar": "En attente",
    "Nenhuma fotografia compatível encontrada.": "Aucune photo compatible trouvée.",
    "Nenhuma fotografia compatível (RAW/JPEG/HEIC/PNG) encontrada nesta pasta.": "Aucune photo compatible (RAW/JPEG/HEIC/PNG) trouvée dans ce dossier.",
    "Pasta não encontrada. Verifica o caminho ou usa 'Escolher Pasta'.": "Dossier introuvable. Vérifiez le chemin ou choisissez un dossier.",
    "Pasta não encontrada: {path}. Usa o botão 'Escolher Pasta' ou verifica a barra '/' inicial.": "Dossier introuvable : {path}. Choisissez un dossier ou vérifiez la barre « / » initiale.",
    "Nenhuma fotografia compatível (RAW/JPEG/HEIC/PNG) encontrada em {path}{hint}.": "Aucune photo compatible (RAW/JPEG/HEIC/PNG) trouvée dans {path}{hint}.",
    " (experimenta ativar 'Incluir subpastas')": " (essayez d’activer « Inclure les sous-dossiers »)",
    "O ficheiro selecionado não é uma fotografia compatível: {file}": "Le fichier sélectionné n’est pas une photo compatible : {file}",
    "Falha na análise de {failed} de {total} fotografias.": "Échec de l’analyse de {failed} photos sur {total}.",
    "Nenhuma fotografia compatível nos ficheiros selecionados.": "Aucune photo compatible dans les fichiers sélectionnés.",
    "O ficheiro selecionado não tem um formato de imagem compatível.": "Le fichier sélectionné n’est pas dans un format d’image compatible.",
    "0 fotos na raiz, mas existem {count} fotos em subpastas. Ativa 'Incluir subpastas'.": "Aucune photo à la racine, mais {count} photos trouvées dans les sous-dossiers. Activez « Inclure les sous-dossiers ».",
    "{count} fotografia(s) pronta(s) a importar ({raw} RAW · {standard} JPEG/HEIC/PNG).": "{count} photo(s) prête(s) à importer ({raw} RAW · {standard} JPEG/HEIC/PNG).",
    "{count} fotografia(s) selecionada(s).": "{count} photo(s) sélectionnée(s).",
    "Ficheiro detetado ({file}). Será importado da pasta {folder}.": "Fichier détecté ({file}). Il sera importé depuis le dossier {folder}.",
    "Foto acidental ou sem detalhe útil detetada": "Photo accidentelle ou sans détail utile détecté",
    "Olhos fechados ou a piscar detetados": "Yeux fermés ou clignement détectés",
    "Pessoa/rosto fora de foco ({actual} < {threshold})": "Personne/visage flou ({actual} < {threshold})",
    "Nitidez insuficiente ({actual} < {threshold})": "Netteté insuffisante ({actual} < {threshold})",
    "Exposição crítica ({actual}/100)": "Exposition critique ({actual}/100)",
    "Modo Manual · Score {score}/100 ({category})": "Mode manuel · Score {score}/100 ({category})",
    "Selecionada · Score {score}/100 ({category})": "Sélectionnée · Score {score}/100 ({category})",
    "Melhor do Stack #{id} ({count} fotos) · Score {score}/100 ({category})": "Meilleure de la pile nº {id} ({count} photos) · Score {score}/100 ({category})",
    "Duplicado no Stack #{id} · Vencedora: {name} ({winner} vs {score})": "Doublon dans la pile nº {id} · Gagnante : {name} ({winner} contre {score})",
    " · Stack #{id}": " · Pile nº {id}",
    "portrait": "Portrait",
    "wedding_event": "Mariage / événement",
    "landscape": "Paysage",
    "sports_action": "Sport / action",
    "product": "Produit",
    "accidental": "Accidentelle",
    "conservative": "Conservateur",
    "balanced": "Équilibré",
    "aggressive": "Agressif",
    "auto": "Automatique",
    "Stack #{id} ({count} fotos)": "Pile nº {id} ({count} photos)",
    "none": "Aucune",
    "red": "Rouge",
    "yellow": "Jaune",
    "green": "Vert",
    "blue": "Bleu",
    "purple": "Violet",
    "Apagar o álbum \u201c{name}\u201d?": "Supprimer l’album \u201c{name}\u201d ?",
    "Serão apagados o álbum, as classificações e a análise de {count} fotografias. Os ficheiros originais permanecem no disco e não são alterados.":
      "L’album, les notes et l’analyse de {count} photos seront supprimés. Les fichiers originaux restent sur le disque et ne sont pas modifiés.",
    "A apagar...": "Suppression...",
    "Não foi possível guardar a alteração. A fotografia voltou ao estado anterior.":
      "Impossible d’enregistrer la modification. La photo a été restaurée dans son état précédent.",
    "Cull logs": "Journaux de tri",
    "Easy report": "Rapport simplifié",
    "No cull logs yet. Run a cull first.": "Aucun journal de tri pour le moment. Lancez d’abord un tri.",
    "Select a cull run to analyze it.": "Sélectionnez une exécution de tri pour l’analyser.",
    "Photos checked": "Photos vérifiées",
    "Keepers": "Photos conservées",
    "Rejected": "Rejetées",
    "Why photos were rejected": "Pourquoi des photos ont été rejetées",
    "Nothing was rejected.": "Rien n’a été rejeté.",
    "Scenes found": "Scènes trouvées",
    "AI used": "IA utilisée",
    "Scene AI: worked": "IA de scène : a fonctionné",
    "photos classified": "photos classées",
    "Faces": "Visages",
    "in": "dans",
    "photos": "photos",
    "Full technical log: use the TXT, JSON or CSV export above.": "Journal technique complet : utilisez l’export TXT, JSON ou CSV ci-dessus.",
    "Search photos...": "Rechercher des photos...",
  },
};

export function resolveSystemLanguage(languages: readonly string[]): AppLanguage {
  for (const locale of languages) {
    const base = locale.toLowerCase().split(/[-_]/, 1)[0];
    if (base === "pt" || base === "fr") return base;
  }
  return "en";
}

function isLanguagePreference(value: string | null): value is LanguagePreference {
  return value === "system" || value === "pt" || value === "en" || value === "fr";
}

function getSystemLanguage(): AppLanguage {
  return resolveSystemLanguage(
    typeof navigator === "undefined"
      ? []
      : navigator.languages?.length
        ? navigator.languages
        : [navigator.language]
  );
}

interface I18nContextValue {
  language: AppLanguage;
  preference: LanguagePreference;
  setPreference: (preference: LanguagePreference) => void;
  t: (source: string, values?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

function translateDynamic(language: AppLanguage, source: string): string | null {
  if (language === "pt") return source;
  const dictionary = messages[language];
  const interpolate = (template: string, values: Record<string, string | number>) =>
    Object.entries(values).reduce(
      (text, [key, value]) => text.replaceAll(`{${key}}`, String(value)),
      template
    );
  const category = (value: string) => dictionary[value] ?? value;

  const stackSuffix = source.match(/ · Stack #(\d+)$/);
  const reason = stackSuffix ? source.slice(0, stackSuffix.index) : source;
  const suffix = stackSuffix
    ? interpolate(dictionary[" · Stack #{id}"] ?? " · Stack #{id}", { id: stackSuffix[1] })
    : "";
  if (stackSuffix && dictionary[reason]) return dictionary[reason] + suffix;

  let match = reason.match(/^Pessoa\/rosto fora de foco \((\d+) < (\d+)\)$/);
  if (match) {
    return interpolate(dictionary["Pessoa/rosto fora de foco ({actual} < {threshold})"], {
      actual: match[1],
      threshold: match[2],
    }) + suffix;
  }
  match = reason.match(/^Nitidez insuficiente \((\d+) < (\d+)\)$/);
  if (match) {
    return interpolate(dictionary["Nitidez insuficiente ({actual} < {threshold})"], {
      actual: match[1],
      threshold: match[2],
    }) + suffix;
  }
  match = reason.match(/^Exposição crítica \((\d+)\/100\)$/);
  if (match) {
    return interpolate(dictionary["Exposição crítica ({actual}/100)"], {
      actual: match[1],
    }) + suffix;
  }

  match = source.match(/^Modo Manual · Score (\d+)\/100 \(([^)]+)\)$/);
  if (match) {
    return interpolate(dictionary["Modo Manual · Score {score}/100 ({category})"], {
      score: match[1],
      category: category(match[2]),
    });
  }
  match = source.match(/^Selecionada · Score (\d+)\/100 \(([^)]+)\)$/);
  if (match) {
    return interpolate(dictionary["Selecionada · Score {score}/100 ({category})"], {
      score: match[1],
      category: category(match[2]),
    });
  }
  match = source.match(/^Melhor do Stack #(\d+) \((\d+) fotos\) · Score (\d+)\/100 \(([^)]+)\)$/);
  if (match) {
    return interpolate(dictionary["Melhor do Stack #{id} ({count} fotos) · Score {score}/100 ({category})"], {
      id: match[1],
      count: match[2],
      score: match[3],
      category: category(match[4]),
    });
  }
  match = source.match(/^Duplicado no Stack #(\d+) · Vencedora: (.+) \((\d+) vs (\d+)\)$/);
  if (match) {
    return interpolate(dictionary["Duplicado no Stack #{id} · Vencedora: {name} ({winner} vs {score})"], {
      id: match[1],
      name: match[2],
      winner: match[3],
      score: match[4],
    });
  }
  match = source.match(/^(\d+) fotografia\(s\) pronta\(s\) a importar \((\d+) RAW · (\d+) JPEG\/HEIC\/PNG\)\.$/);
  if (match) {
    return interpolate(dictionary["{count} fotografia(s) pronta(s) a importar ({raw} RAW · {standard} JPEG/HEIC/PNG)."], {
      count: match[1],
      raw: match[2],
      standard: match[3],
    });
  }
  match = source.match(/^(\d+) fotografia\(s\) selecionada\(s\)\.$/);
  if (match) {
    return interpolate(dictionary["{count} fotografia(s) selecionada(s)."], { count: match[1] });
  }
  match = source.match(/^0 fotos na raiz, mas existem (\d+) fotos em subpastas\. Ativa 'Incluir subpastas'\.$/);
  if (match) {
    return interpolate(dictionary["0 fotos na raiz, mas existem {count} fotos em subpastas. Ativa 'Incluir subpastas'."], {
      count: match[1],
    });
  }
  match = source.match(/^Ficheiro detetado \((.+)\)\. Será importado da pasta (.+)\.$/);
  if (match) {
    return interpolate(dictionary["Ficheiro detetado ({file}). Será importado da pasta {folder}."], {
      file: match[1],
      folder: match[2],
    });
  }
  match = source.match(/^Pasta não encontrada: (.+)\. Usa o botão 'Escolher Pasta' ou verifica a barra '\/' inicial\.$/);
  if (match) {
    return interpolate(dictionary["Pasta não encontrada: {path}. Usa o botão 'Escolher Pasta' ou verifica a barra '/' inicial."], {
      path: match[1],
    });
  }
  match = source.match(/^Nenhuma fotografia compatível \(RAW\/JPEG\/HEIC\/PNG\) encontrada em (.+?)( \(experimenta ativar 'Incluir subpastas'\))?\.$/);
  if (match) {
    return interpolate(dictionary["Nenhuma fotografia compatível (RAW/JPEG/HEIC/PNG) encontrada em {path}{hint}."], {
      path: match[1],
      hint: match[2] ? dictionary[" (experimenta ativar 'Incluir subpastas')"] : "",
    });
  }
  match = source.match(/^O ficheiro selecionado não é uma fotografia compatível: (.+)$/);
  if (match) {
    return interpolate(dictionary["O ficheiro selecionado não é uma fotografia compatível: {file}"], {
      file: match[1],
    });
  }
  match = source.match(/^Falha na análise de (\d+) de (\d+) fotografias\.$/);
  if (match) {
    return interpolate(dictionary["Falha na análise de {failed} de {total} fotografias."], {
      failed: match[1],
      total: match[2],
    });
  }
  match = source.match(/^Não foi possível remover a origem (.+): (.+)$/);
  if (match) {
    return interpolate(
      dictionary["Não foi possível remover a origem {path}: {error}"] ??
        (language === "en"
          ? "Could not remove source {path}: {error}"
          : "Impossible de supprimer la source {path} : {error}"),
      { path: match[1], error: match[2] }
    );
  }
  return null;
}

export const I18nProvider: React.FC<React.PropsWithChildren> = ({ children }) => {
  const [preference, setPreferenceState] = useState<LanguagePreference>(() => {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    return isLanguagePreference(saved) ? saved : "system";
  });
  const [systemLanguage, setSystemLanguage] = useState(getSystemLanguage);
  const language = preference === "system" ? systemLanguage : preference;

  useEffect(() => {
    const updateSystemLanguage = () => setSystemLanguage(getSystemLanguage());
    window.addEventListener("languagechange", updateSystemLanguage);
    return () => window.removeEventListener("languagechange", updateSystemLanguage);
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const setPreference = useCallback((next: LanguagePreference) => {
    window.localStorage.setItem(STORAGE_KEY, next);
    setPreferenceState(next);
  }, []);

  const t = useCallback(
    (source: string, values?: Record<string, string | number>) => {
      let translated = messages[language][source] ?? translateDynamic(language, source) ?? source;
      if (values) {
        for (const [key, value] of Object.entries(values)) {
          translated = translated.replaceAll(`{${key}}`, String(value));
        }
      }
      return translated;
    },
    [language]
  );

  const value = useMemo(
    () => ({ language, preference, setPreference, t }),
    [language, preference, setPreference, t]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  const context = useContext(I18nContext);
  if (!context) throw new Error("useI18n must be used within I18nProvider");
  return context;
}

export const LanguageSelect: React.FC = () => {
  const { preference, setPreference, t } = useI18n();
  return (
    <label className="no-drag inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-[#0d0f14] px-2.5 py-1.5 text-xs text-zinc-300">
      <Languages className="h-3.5 w-3.5 text-emerald-400" />
      <span className="sr-only">{t("Language")}</span>
      <select
        aria-label={t("Language")}
        value={preference}
        onChange={(event) => setPreference(event.target.value as LanguagePreference)}
        className="bg-transparent text-zinc-200 outline-none"
      >
        <option value="system">{t("System default")}</option>
        <option value="pt">Português</option>
        <option value="en">English</option>
        <option value="fr">Français</option>
      </select>
    </label>
  );
};
