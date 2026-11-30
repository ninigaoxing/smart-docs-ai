"use strict";

const byId = (id) => document.getElementById(id);
const elements = {
  uploadForm: byId("upload-form"),
  file: byId("pdf-file"),
  fileLabel: byId("file-label"),
  upload: byId("upload-button"),
  libraryStatus: byId("library-status"),
  documentFilterField: byId("document-filter-field"),
  documentFilter: byId("document-filter"),
  documentList: byId("document-list"),
  documentCount: byId("document-count"),
  refreshLibrary: byId("refresh-library"),
  remove: byId("delete-button"),
  activeDocument: byId("active-document"),
  questionForm: byId("question-form"),
  question: byId("question"),
  query: byId("query"),
  mode: byId("search-mode"),
  ask: byId("ask-button"),
  questionStatus: byId("question-status"),
  result: byId("result-panel"),
  answer: byId("answer"),
  copyAnswer: byId("copy-answer"),
  copyStatus: byId("copy-status"),
  citations: byId("citations"),
  sourceSection: byId("source-section"),
  sources: byId("sources"),
  citedPageSection: byId("cited-page-section"),
  citedPages: byId("cited-pages"),
};

let documents = [];
let libraryLoaded = false;
let activeId = null;
let busy = false;
let copyText = "";

function node(tag, text, className) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

function status(element, message, failed = false) {
  element.textContent = message;
  element.dataset.error = String(failed);
  element.hidden = !message;
}

async function request(path, options) {
  let response;
  try {
    response = await fetch(path, options);
  } catch {
    throw new Error("请求未能完成。请确认 SmartDocs AI 本地服务正在运行，再重试。");
  }
  if (response.status === 204) return null;
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(typeof data?.detail === "string" ? data.detail : `请求失败（HTTP ${response.status}）`);
  }
  if (!data) throw new Error("服务器返回了无法读取的结果。");
  return data;
}

function selectedDocument() {
  return documents.find((entry) => entry.document_id === activeId);
}

function updateControls() {
  elements.file.disabled = busy;
  elements.upload.disabled = busy || !elements.file.files.length;
  elements.refreshLibrary.disabled = busy;
  elements.ask.disabled = busy || !selectedDocument();
  elements.remove.disabled = busy;
  elements.remove.hidden = !selectedDocument();
  elements.query.disabled = busy;
  elements.mode.disabled = busy;
  elements.documentList.querySelectorAll("button").forEach((item) => { item.disabled = busy; });
}

function visibleDocuments() {
  const filter = elements.documentFilter.value.trim().toLowerCase();
  return documents.filter((entry) => entry.filename.toLowerCase().includes(filter));
}

function renderLibrary() {
  const visible = visibleDocuments();
  elements.documentFilterField.hidden = !documents.length;
  elements.documentCount.hidden = !libraryLoaded;
  elements.documentCount.textContent = elements.documentFilter.value.trim() && documents.length
    ? `${visible.length} / ${documents.length} 份`
    : `${documents.length} 份`;
  elements.documentList.replaceChildren();
  if (!documents.length) {
    elements.documentList.append(node("p", libraryLoaded ? "文档库为空。" : "文档库尚未载入。", "muted"));
  } else if (!visible.length) {
    elements.documentList.append(node("p", "没有匹配的文件名。", "muted"));
  }
  for (const entry of visible) {
    const button = node("button", "", "document-entry");
    button.type = "button";
    button.setAttribute("aria-pressed", String(entry.document_id === activeId));
    button.append(node("span", entry.filename));
    button.append(node("small", `文档 #${entry.document_id}`));
    button.addEventListener("click", () => {
      selectDocument(entry.document_id);
      elements.documentList.querySelector('[aria-pressed="true"]')?.focus();
    });
    elements.documentList.append(button);
  }
  const selected = selectedDocument();
  elements.activeDocument.textContent = selected
    ? selected.filename
    : "上传或选择文档后开始提问。";
  updateControls();
}

elements.documentFilter.addEventListener("input", renderLibrary);

function selectDocument(id) {
  if (activeId !== id) {
    activeId = id;
    elements.result.hidden = true;
    status(elements.questionStatus, "");
  }
  renderLibrary();
}

async function runAction(statusElement, waitingMessage, action) {
  busy = true;
  updateControls();
  status(statusElement, waitingMessage);
  try {
    await action();
  } catch (error) {
    status(statusElement, error.message || "操作失败，请重试。", true);
  } finally {
    busy = false;
    updateControls();
  }
}

function renderAnswer(data, question) {
  byId("answered-question").textContent = question;
  elements.answer.textContent = data.answer;
  elements.citations.replaceChildren();
  elements.sources.replaceChildren();
  elements.citedPages.replaceChildren();
  const cited = new Set(data.citations || []);
  const pageLabels = [...cited].map((page) => `第 ${page} 页`).join("、");
  copyText = pageLabels ? `${data.answer}\n\n来源 ${data.filename}（${pageLabels}）` : data.answer;
  status(elements.copyStatus, "");
  const matches = data.matches || [];
  const pages = new Map((data.pages || []).map((page) => [page.page, page]));

  for (const match of matches) {
    const source = node("details", "", "source-row");
    source.open = cited.has(match.page);
    source.append(node("summary", `第 ${match.page} 页${source.open ? " · 已引用" : ""}`));
    source.append(node("p", match.text));
    elements.sources.append(source);
  }
  for (const pageNumber of cited) {
    const page = pages.get(pageNumber);
    if (!page) continue;
    const fullPage = node("details", "", "source-row");
    const summary = node("summary", `第 ${pageNumber} 页全文`);
    fullPage.append(summary, node("p", page.text));
    elements.citedPages.append(fullPage);

    const citation = node("button", `第 ${pageNumber} 页`, "citation");
    citation.type = "button";
    citation.addEventListener("click", () => {
      fullPage.open = true;
      summary.focus();
    });
    elements.citations.append(citation);
  }
  elements.sourceSection.hidden = !matches.length;
  elements.citedPageSection.hidden = !elements.citedPages.children.length;
  elements.result.hidden = false;
}

elements.copyAnswer.addEventListener("click", async () => {
  const text = copyText;
  try {
    await navigator.clipboard.writeText(text);
    if (text === copyText) status(elements.copyStatus, "已复制。");
  } catch {
    if (text === copyText) status(elements.copyStatus, "浏览器未能写入剪贴板，请选中文字手动复制。", true);
  }
});

elements.file.addEventListener("change", () => {
  const file = elements.file.files[0];
  let error = "";
  if (file && !file.name.toLowerCase().endsWith(".pdf")) {
    error = "请选择 PDF 文件。";
  } else if (file && file.size > 10 * 1024 * 1024) {
    error = "PDF 文件不能超过 10 MiB。";
  }
  if (error) elements.file.value = "";
  elements.fileLabel.textContent = elements.file.files[0]?.name || "选择 PDF";
  status(elements.libraryStatus, error, Boolean(error));
  updateControls();
});

elements.uploadForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const file = elements.file.files[0];
  if (busy || !file) return;
  const data = new FormData();
  data.set("file", file);
  runAction(elements.libraryStatus, "正在上传并提取文本…", async () => {
    const saved = await request("/library", { method: "POST", body: data });
    const alreadyListed = documents.some((entry) => entry.document_id === saved.document_id);
    if (!alreadyListed) documents.unshift(saved);
    elements.uploadForm.reset();
    elements.fileLabel.textContent = "选择 PDF";
    elements.documentFilter.value = "";
    selectDocument(saved.document_id);
    status(elements.libraryStatus, alreadyListed ? "文档已在库中。" : "已保存。");
  });
});

elements.question.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || !event.ctrlKey || event.isComposing) return;
  event.preventDefault();
  if (!event.repeat && !elements.ask.disabled) {
    elements.questionForm.requestSubmit(elements.ask);
  }
});

elements.questionForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const question = elements.question.value.trim();
  const query = elements.query.value.trim();
  const mode = elements.mode.value;
  if (busy || !selectedDocument()) return;
  if (!question || (mode === "keyword" && !query)) {
    if (mode === "keyword" && !query) {
      elements.query.closest("details").open = true;
      elements.query.focus();
      status(elements.questionStatus, "关键词检索需要填写关键词。", true);
    } else {
      elements.question.focus();
      status(elements.questionStatus, "请输入要提问的内容。", true);
    }
    return;
  }
  const data = new FormData();
  data.set("question", question);
  data.set("query", query);
  data.set("semantic_search", String(mode === "semantic"));
  data.set("vector_search", String(mode === "character"));
  data.set("compact_response", "true");
  runAction(elements.questionStatus, "正在检索并生成回答…", async () => {
    const reply = await request(`/library/${activeId}/query`, { method: "POST", body: data });
    renderAnswer(reply, question);
    status(elements.questionStatus, "回答已就绪。");
  });
});

elements.remove.addEventListener("click", () => {
  const selected = selectedDocument();
  if (busy || !selected || !window.confirm(`从文档库删除「${selected.filename}」？`)) return;
  runAction(elements.libraryStatus, "正在删除…", async () => {
    await request(`/library/${selected.document_id}`, { method: "DELETE" });
    documents = documents.filter((entry) => entry.document_id !== selected.document_id);
    if (!documents.length) elements.documentFilter.value = "";
    selectDocument(visibleDocuments()[0]?.document_id ?? null);
    status(elements.libraryStatus, "已删除。");
  });
});

function loadLibrary() {
  if (busy) return;
  runAction(elements.libraryStatus, "正在读取文档库…", async () => {
    const data = await request("/library");
    documents = data.documents;
    libraryLoaded = true;
    if (selectedDocument()) {
      renderLibrary();
    } else {
      selectDocument(visibleDocuments()[0]?.document_id ?? null);
    }
    status(elements.libraryStatus, "");
  });
}

elements.refreshLibrary.addEventListener("click", loadLibrary);
renderLibrary();
loadLibrary();
