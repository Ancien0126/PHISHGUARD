(() => {
  "use strict";

  const REMOTE_API_BASE = "https://phishguard-api-ti0v.onrender.com";
  const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
  const API_BASE = LOCAL_HOSTS.has(window.location.hostname) ? window.location.origin : REMOTE_API_BASE;
  const state = {
    mode: "text",
    status: "idle",
    lastRequest: null,
    lastResult: null,
    analysisRun: 0,
    imageFile: null,
    imagePreviewUrl: null,
    imageOcrText: "",
    imageOcrConfidence: null,
    ocrWorkerPromise: null,
    htmlFile: null,
    loadingTimer: null,
    toastTimer: null,
  };

  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const elements = {
    form: $("#analysis-form"),
    statePill: $("#state-pill"),
    stateText: $("#state-text"),
    submit: $("#submit-button"),
    submitLabel: $("#submit-label"),
    formError: $("#form-error"),
    modeGuide: $("#mode-guide"),
    sampleButton: $("#sample-button"),
    clearInputButton: $("#clear-input-button"),
    textContent: $("#text-content"),
    textCount: $("#text-count"),
    textFile: $("#text-file"),
    textFileName: $("#text-file-name"),
    urlContent: $("#url-content"),
    htmlContent: $("#html-content"),
    htmlSourceUrl: $("#html-source-url"),
    htmlFile: $("#html-file"),
    htmlFileName: $("#html-file-name"),
    imageFile: $("#image-file"),
    imageDropzone: $("#image-dropzone"),
    imagePreviewRow: $("#image-preview-row"),
    imagePreview: $("#image-preview"),
    imageFileName: $("#image-file-name"),
    imageFileSize: $("#image-file-size"),
    resultPanel: $("#result-panel"),
    resultTag: $("#result-tag"),
    emptyResult: $("#empty-result"),
    loadingResult: $("#loading-result"),
    loadingMessage: $("#loading-message"),
    loadingSteps: $$(".loading-steps span"),
    failedResult: $("#failed-result"),
    failedMessage: $("#failed-message"),
    successResult: $("#success-result"),
    retry: $("#retry-button"),
    riskScore: $("#risk-score"),
    scoreRing: $("#score-ring"),
    riskLabel: $("#risk-label"),
    summary: $("#summary-text"),
    confidence: $("#confidence-text"),
    processingTime: $("#processing-time"),
    inputType: $("#input-type-label"),
    requestId: $("#request-id"),
    evidenceCount: $("#evidence-count"),
    evidenceList: $("#evidence-list"),
    noEvidence: $("#no-evidence"),
    detectorList: $("#detector-list"),
    recommendationList: $("#recommendation-list"),
    warningsBox: $("#warnings-box"),
    warningsList: $("#warnings-list"),
    copyReport: $("#copy-report-button"),
    exportReport: $("#export-report-button"),
    rerun: $("#rerun-button"),
    sourceReview: $("#source-review"),
    sourcePreview: $("#source-preview"),
    sourceReviewNote: $("#source-review-note"),
    toast: $("#toast"),
  };

  const modeLabels = { text: "文本", url: "网址", html: "HTML", image: "图片" };
  const modeGuides = {
    text: "适合检测邮件、短信、聊天消息或通知正文",
    url: "只需粘贴网址，不要先点击打开",
    html: "粘贴 HTML 源码，或上传需要复核的文件",
    image: "上传邮件、聊天或通知截图，系统会先提取其中的文字",
  };
  const sampleCases = {
    text: "【山东大学教务处】您的统一身份认证即将过期，请在 24 小时内登录 https://login-sdu-verify.example.com/account/confirm?session=20260822 完成验证，否则账号将被暂停使用。",
    url: "https://login-sdu-verify.example.com/account/confirm?session=20260822",
    html: '<!doctype html>\n<html lang="zh-CN">\n  <body>\n    <h1>统一身份认证</h1>\n    <form method="post" action="https://account-confirm.example.net/collect">\n      <input name="username" placeholder="学号" />\n      <input name="password" type="password" placeholder="密码" />\n      <button>立即验证</button>\n    </form>\n  </body>\n</html>',
  };
  const riskLabels = { low: "低风险", medium: "中风险", high: "高风险", critical: "严重风险" };
  const riskColors = { low: "#1daf89", medium: "#d98a1d", high: "#e15d67", critical: "#d63f55" };
  const detectorLabels = { "security-rules-v3": "安全规则引擎 v3", "ai-semantic-v5": "AI 语义分析 v5" };
  const statusLabels = { completed: "已完成", skipped: "未启用 / 已跳过", failed: "调用失败" };

  function setView(mode) {
    const modeChanged = state.mode !== mode;
    state.mode = mode;
    if (modeChanged) invalidateResult();
    document.body.dataset.mode = mode;
    $$(".mode-card").forEach((button) => {
      const active = button.dataset.mode === mode;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-selected", String(active));
    });
    $$(".input-view").forEach((view) => {
      view.hidden = view.dataset.view !== mode;
      view.classList.toggle("is-visible", view.dataset.view === mode);
    });
    clearFormError();
    elements.modeGuide.textContent = modeGuides[mode] || modeGuides.text;
    elements.sampleButton.hidden = mode === "image";
    updateSubmitButton();
  }

  function setStatus(status, message) {
    state.status = status;
    const labels = { idle: "等待输入", analyzing: "检测中", success: "检测成功", error: "检测失败" };
    elements.statePill.dataset.state = status;
    elements.stateText.textContent = labels[status] || message || labels.idle;
    elements.submit.disabled = status === "analyzing";
    elements.submitLabel.textContent = status === "analyzing" ? "分析中…" : "开始检测";
    $$(".mode-card").forEach((button) => { button.disabled = status === "analyzing"; });
    elements.sampleButton.disabled = status === "analyzing";
    elements.clearInputButton.disabled = status === "analyzing";
  }

  function showResultView(view) {
    if (view !== "loading") stopLoadingCycle();
    elements.resultPanel.dataset.view = view;
    elements.emptyResult.hidden = view !== "empty";
    elements.loadingResult.hidden = view !== "loading";
    elements.failedResult.hidden = view !== "failed";
    elements.successResult.hidden = view !== "success";
  }

  function setResultTag(text, kind = "") {
    elements.resultTag.textContent = text;
    elements.resultTag.className = `result-tag${kind ? ` ${kind}` : ""}`;
  }

  function clearFormError() {
    elements.formError.hidden = true;
    elements.formError.textContent = "";
  }

  function showFormError(message) {
    elements.formError.textContent = message;
    elements.formError.hidden = false;
  }

  function showToast(message) {
    window.clearTimeout(state.toastTimer);
    elements.toast.textContent = message;
    elements.toast.hidden = false;
    elements.toast.classList.add("is-visible");
    state.toastTimer = window.setTimeout(() => {
      elements.toast.classList.remove("is-visible");
      window.setTimeout(() => { elements.toast.hidden = true; }, 180);
    }, 2400);
  }

  function updateReportButtons() {
    const disabled = !state.lastResult;
    elements.copyReport.disabled = disabled;
    elements.exportReport.disabled = disabled;
    elements.rerun.disabled = !state.lastResult || state.status === "analyzing";
  }

  function startLoadingCycle() {
    stopLoadingCycle();
    const messages = ["正在读取输入并匹配安全规则…", "规则与 AI 正在交叉核验可疑信号…", "正在整理风险解释和处置建议…"];
    let step = 0;
    const update = () => {
      elements.loadingMessage.textContent = messages[step];
      elements.loadingSteps.forEach((item, index) => item.classList.toggle("is-active", index === step));
      step = (step + 1) % messages.length;
    };
    update();
    state.loadingTimer = window.setInterval(update, 1800);
  }

  function stopLoadingCycle() {
    if (state.loadingTimer) window.clearInterval(state.loadingTimer);
    state.loadingTimer = null;
  }

  function updateSubmitButton() {
    if (state.status === "analyzing") return;
    elements.submit.disabled = false;
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function getTextType() {
    return $("input[name=source_type]:checked")?.value || "other";
  }

  function validateInput() {
    if (state.mode === "text" && !elements.textContent.value.trim()) return "请先粘贴或输入需要检测的文本。";
    if (state.mode === "text" && elements.textContent.value.length > 100000) return "文本内容超过 100,000 个字符，请缩短后重试。";
    if (state.mode === "url") {
      const value = elements.urlContent.value.trim();
      if (!value) return "请输入需要检测的网址。";
      try {
        const url = new URL(value);
        if (!["http:", "https:"].includes(url.protocol) || !url.hostname) throw new Error();
      } catch {
        return "网址格式不正确，请输入以 http:// 或 https:// 开头的完整网址。";
      }
    }
    if (state.mode === "html" && !elements.htmlContent.value.trim()) return "请粘贴 HTML 源代码，或选择一个 .html 文件。";
    if (state.mode === "html" && elements.htmlContent.value.length > 100000) return "HTML 内容超过 100,000 个字符，请缩短后重试。";
    if (state.mode === "html" && elements.htmlSourceUrl.value.trim()) {
      try {
        const sourceUrl = new URL(elements.htmlSourceUrl.value.trim());
        if (!["http:", "https:"].includes(sourceUrl.protocol) || !sourceUrl.hostname) throw new Error();
      } catch {
        return "页面来源网址格式不正确，请输入以 http:// 或 https:// 开头的完整网址。";
      }
    }
    if (state.mode === "image" && !state.imageFile) return "请选择一张 PNG、JPG、JPEG 或 WEBP 图片。";
    return "";
  }

  async function buildRequest() {
    if (state.mode === "text") {
      return { endpoint: "/api/v1/analyze/text", init: { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: elements.textContent.value.trim(), source_type: getTextType() }) } };
    }
    if (state.mode === "url") {
      return { endpoint: "/api/v1/analyze/url", init: { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: elements.urlContent.value.trim() }) } };
    }
    if (state.mode === "html") {
      const sourceUrl = elements.htmlSourceUrl.value.trim();
      return { endpoint: "/api/v1/analyze/html", init: { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ html: elements.htmlContent.value.trim(), source_url: sourceUrl || null }) } };
    }
    const ocrResult = await extractImageText(state.imageFile);
    return {
      endpoint: "/api/v1/analyze/text",
      init: {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: ocrResult.text, source_type: "other" }),
      },
      resultInputType: "image",
      ocrConfidence: ocrResult.confidence,
    };
  }

  function updateOcrProgress(message) {
    stopLoadingCycle();
    const labels = {
      "loading tesseract core": "正在加载图片识别引擎",
      "initializing tesseract": "正在初始化图片识别引擎",
      "loading language traineddata": "正在加载中英文识别模型",
      "initializing api": "正在准备文字识别",
      "recognizing text": "正在提取图片中的文字",
    };
    const label = labels[message.status] || "正在处理图片";
    const progress = Number(message.progress);
    const percentage = Number.isFinite(progress) && progress > 0 ? `（${Math.round(progress * 100)}%）` : "";
    elements.loadingMessage.textContent = `${label}${percentage}…`;
    elements.loadingSteps.forEach((item, index) => item.classList.toggle("is-active", index === 0));
  }

  async function getOcrWorker() {
    if (!window.Tesseract?.createWorker) {
      throw new Error("图片文字识别组件加载失败，请检查网络后刷新页面重试。");
    }
    if (!state.ocrWorkerPromise) {
      state.ocrWorkerPromise = window.Tesseract.createWorker("chi_sim+eng", 1, { logger: updateOcrProgress })
        .then(async (worker) => {
          await worker.setParameters({ preserve_interword_spaces: "1" });
          return worker;
        })
        .catch((error) => {
          state.ocrWorkerPromise = null;
          throw error;
        });
    }
    return state.ocrWorkerPromise;
  }

  async function extractImageText(file) {
    if (state.imageOcrText) {
      return { text: state.imageOcrText, confidence: state.imageOcrConfidence };
    }
    try {
      const worker = await getOcrWorker();
      const result = await worker.recognize(file);
      const text = result.data.text.trim();
      if (!text) throw new Error("图片中没有识别到可分析的文字，请换用更清晰、文字更完整的截图。");
      if (text.length > 100000) throw new Error("图片中识别出的文字超过 100,000 个字符，请裁剪图片后重试。");
      state.imageOcrText = text;
      state.imageOcrConfidence = Number.isFinite(Number(result.data.confidence)) ? Number(result.data.confidence) : null;
      return { text: state.imageOcrText, confidence: state.imageOcrConfidence };
    } catch (error) {
      if (error instanceof Error && /图片中|组件加载失败/.test(error.message)) throw error;
      throw new Error("图片文字识别失败，请检查网络，或换用更清晰的 PNG/JPG 截图后重试。");
    }
  }

  async function runAnalysis({ reuseLastRequest = false } = {}) {
    clearFormError();
    const validationError = validateInput();
    if (validationError) {
      showFormError(validationError);
      return;
    }
    state.lastResult = null;
    updateReportButtons();
    setStatus("analyzing");
    setResultTag("正在分析…");
    showResultView("loading");
    if (state.mode === "image") {
      stopLoadingCycle();
      elements.loadingMessage.textContent = state.imageOcrText ? "正在使用已提取的图片文字…" : "正在准备图片文字识别…";
      elements.loadingSteps.forEach((item, index) => item.classList.toggle("is-active", index === 0));
    } else {
      startLoadingCycle();
    }
    const analysisRun = ++state.analysisRun;
    elements.resultTag.scrollIntoView({ behavior: "smooth", block: "nearest" });

    try {
      const request = reuseLastRequest && state.lastRequest ? state.lastRequest : await buildRequest();
      if (analysisRun !== state.analysisRun) return;
      state.lastRequest = request;
      if (request.resultInputType === "image") startLoadingCycle();
      const response = await fetch(`${API_BASE}${state.lastRequest.endpoint}`, state.lastRequest.init);
      const data = await response.json().catch(() => ({}));
      if (analysisRun !== state.analysisRun) return;
      if (!response.ok) throw new Error(getApiError(data, response.status));
      if (request.resultInputType === "image") {
        data.input_type = "image";
        const confidence = Number.isFinite(request.ocrConfidence) ? `，OCR 识别置信度约 ${Math.round(request.ocrConfidence)}%` : "";
        data.warnings = [...(data.warnings || []), `图片在浏览器本地完成文字提取${confidence}；识别结果可能存在误差，请结合原图复核。`];
      }
      renderSuccess(data);
      setStatus("success");
      setResultTag("检测成功", "success");
      showResultView("success");
      updateReportButtons();
    } catch (error) {
      if (analysisRun !== state.analysisRun) return;
      const message = error instanceof TypeError ? "无法连接统一检测服务，请检查网络后稍后重试。" : error.message || "检测服务暂时不可用，请稍后重试。";
      elements.failedMessage.textContent = message;
      setStatus("error");
      setResultTag("检测失败", "error");
      showResultView("failed");
      updateReportButtons();
    }
  }

  function getApiError(data, status) {
    const detail = data?.detail;
    if (typeof detail === "string") {
      const known = { "No configured detector supports this input": "当前输入类型暂时没有可用的检测模块。", "File is empty": "上传文件为空，请重新选择文件。" };
      return known[detail] || translateBackendMessage(detail) || `检测请求失败（${status}）。`;
    }
    if (Array.isArray(detail)) return "输入内容格式不正确，请检查后重试。";
    return `检测请求失败（${status}），请稍后重试。`;
  }

  function translateBackendMessage(message) {
    if (/exceeds.*characters/i.test(message)) return "输入内容超出长度限制，请适当缩短后重试。";
    if (/exceeds.*bytes/i.test(message)) return "输入内容过大，请适当缩短后重试。";
    if (/unsupported file type/i.test(message)) return "文件格式不受支持，请选择规定格式的文件。";
    if (/content does not match/i.test(message)) return "文件内容与扩展名不匹配，请重新选择图片。";
    if (/AI service/i.test(message)) return "AI 检测服务暂时不可用，请稍后重试。";
    return "统一检测服务返回了错误，请稍后重试。";
  }

  function renderSuccess(data) {
    state.lastResult = data;
    const level = data.risk_level || "low";
    const score = Number.isFinite(Number(data.risk_score)) ? Number(data.risk_score) : 0;
    const color = riskColors[level] || riskColors.low;
    animateScore(score);
    elements.scoreRing.style.setProperty("--score-deg", `${Math.max(0, Math.min(100, score)) * 3.6}deg`);
    elements.scoreRing.style.setProperty("--risk-color", color);
    elements.riskLabel.textContent = riskLabels[level] || level;
    elements.riskLabel.parentElement.className = `risk-overview-copy risk-${level}`;
    elements.riskLabel.style.color = color;
    elements.riskLabel.style.background = `${color}18`;
    elements.summary.textContent = data.summary || "统一后端未返回检测摘要。";
    elements.confidence.textContent = `综合置信度 ${formatConfidence(data.confidence)}`;
    elements.processingTime.textContent = `${data.processing_ms ?? "—"} ms`;
    elements.inputType.textContent = modeLabels[data.input_type] || modeLabels[state.mode];
    elements.requestId.textContent = data.request_id ? `${String(data.request_id).slice(0, 12)}…` : "—";
    elements.requestId.title = data.request_id || "";
    renderEvidence(data.evidence || []);
    renderDetectors(data.detector_statuses || []);
    renderRecommendations(data.recommendations || []);
    renderWarnings(data.warnings || []);
    renderSourceReview(data);
    elements.successResult.classList.remove("is-entering");
    requestAnimationFrame(() => elements.successResult.classList.add("is-entering"));
  }

  function animateScore(target) {
    const started = performance.now();
    const duration = 620;
    const from = Number(elements.riskScore.textContent) || 0;
    const tick = (now) => {
      const progress = Math.min(1, (now - started) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      elements.riskScore.textContent = String(Math.round(from + (target - from) * eased));
      if (progress < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  function formatConfidence(value) {
    const number = Number(value);
    return Number.isFinite(number) ? `${Math.round(number * 100)}%` : "—";
  }

  function renderEvidence(evidence) {
    elements.evidenceCount.textContent = `${evidence.length} 条`;
    elements.evidenceList.innerHTML = "";
    elements.noEvidence.hidden = evidence.length > 0;
    evidence.forEach((item) => {
      const severity = Number(item.severity) >= 80 ? "high" : Number(item.severity) < 45 ? "low" : "medium";
      const card = document.createElement("article");
      card.className = "evidence-card";
      card.dataset.severity = severity;
      const title = escapeHtml(item.title || "可疑特征");
      const description = escapeHtml(item.description || "检测到与安全风险相关的特征。");
      const quote = item.evidence ? `<div class="evidence-quote">“${escapeHtml(item.evidence)}”</div>` : "";
      const sources = (item.sources || []).map((source) => `<span class="source-chip">${escapeHtml(detectorLabels[source] || source)}</span>`).join("");
      card.innerHTML = `<div class="evidence-card-top"><span class="evidence-mark"></span><h4>${title}</h4><span class="evidence-severity">${severityText(severity)}</span></div><p class="evidence-description">${description}</p>${quote}${sources ? `<div class="evidence-sources">${sources}</div>` : ""}`;
      elements.evidenceList.appendChild(card);
    });
  }

  function severityText(severity) { return { low: "较低", medium: "中等", high: "高危" }[severity] || "提示"; }

  function renderDetectors(statuses) {
    elements.detectorList.innerHTML = "";
    if (!statuses.length) {
      elements.detectorList.innerHTML = '<div class="no-evidence">暂无检测来源状态。</div>';
      return;
    }
    statuses.forEach((item) => {
      const status = item.status || "skipped";
      const score = item.score == null ? "" : ` · <span class="detector-score">${item.score} 分</span>`;
      const statusText = statusLabels[status] || status;
      const row = document.createElement("div");
      row.className = "detector-row";
      row.title = item.detail || "";
      row.innerHTML = `<span class="detector-name"><span class="detector-dot ${escapeHtml(status)}"></span>${escapeHtml(detectorLabels[item.detector] || item.detector)}</span><span class="detector-status">${escapeHtml(statusText)}${score}</span>`;
      elements.detectorList.appendChild(row);
    });
  }

  function renderRecommendations(items) {
    elements.recommendationList.innerHTML = "";
    (items.length ? items : ["检测结果仅供辅助判断，请结合来源和上下文进行人工核验。"]).forEach((item) => {
      const li = document.createElement("li");
      li.textContent = item;
      elements.recommendationList.appendChild(li);
    });
  }

  function renderWarnings(warnings) {
    elements.warningsList.innerHTML = "";
    elements.warningsBox.hidden = !warnings.length;
    warnings.forEach((warning) => { const li = document.createElement("li"); li.textContent = warning; elements.warningsList.appendChild(li); });
  }

  function renderSourceReview(data) {
    const raw = state.mode === "text" ? elements.textContent.value.trim() : state.mode === "html" ? elements.htmlContent.value.trim() : state.mode === "image" ? state.imageOcrText : "";
    if (!raw) {
      elements.sourceReview.hidden = true;
      return;
    }
    const maxLength = 8000;
    const displaySource = raw.slice(0, maxLength);
    const phrases = (data.evidence || []).map((item) => item.evidence).filter((item) => typeof item === "string" && item.trim().length >= 2);
    const matches = findHighlightRanges(displaySource, phrases);
    elements.sourcePreview.innerHTML = renderHighlightedSource(displaySource, matches) + (raw.length > maxLength ? '<span class="source-truncated">\n…原文较长，仅展示前 8,000 个字符</span>' : "");
    elements.sourceReviewNote.textContent = matches.length ? `已标记 ${matches.length} 处可疑片段` : "暂未定位到可直接标记的原文";
    elements.sourceReview.hidden = false;
  }

  function findHighlightRanges(source, phrases) {
    const ranges = [];
    phrases.forEach((phrase) => {
      const needle = phrase.trim().slice(0, 180);
      if (!needle) return;
      const lowerSource = source.toLocaleLowerCase();
      const lowerNeedle = needle.toLocaleLowerCase();
      let from = 0;
      while (from < source.length) {
        const start = lowerSource.indexOf(lowerNeedle, from);
        if (start === -1) break;
        ranges.push([start, start + needle.length]);
        from = start + needle.length;
      }
    });
    ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
    return ranges.reduce((merged, range) => {
      const previous = merged[merged.length - 1];
      if (previous && range[0] <= previous[1]) previous[1] = Math.max(previous[1], range[1]);
      else merged.push([...range]);
      return merged;
    }, []);
  }

  function renderHighlightedSource(source, ranges) {
    if (!ranges.length) return escapeHtml(source);
    let cursor = 0;
    return ranges.map(([start, end]) => {
      const html = `${escapeHtml(source.slice(cursor, start))}<mark>${escapeHtml(source.slice(start, end))}</mark>`;
      cursor = end;
      return html;
    }).join("") + escapeHtml(source.slice(cursor));
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" }[character]));
  }

  function reportText() {
    const data = state.lastResult;
    if (!data) return "";
    const evidence = (data.evidence || []).map((item, index) => `${index + 1}. ${item.title || "可疑特征"}\n   ${item.description || ""}${item.evidence ? `\n   原文：${item.evidence}` : ""}`).join("\n");
    const detectors = (data.detector_statuses || []).map((item) => `${detectorLabels[item.detector] || item.detector}：${statusLabels[item.status] || item.status}${item.score == null ? "" : `，${item.score} 分`}`).join("\n");
    const recommendations = (data.recommendations || []).map((item) => `- ${item}`).join("\n");
    const warnings = (data.warnings || []).map((item) => `- ${item}`).join("\n");
    return [
      "PhishGuard 检测报告",
      `检测类型：${modeLabels[data.input_type] || modeLabels[state.mode]}`,
      `风险等级：${riskLabels[data.risk_level] || data.risk_level}`,
      `风险分数：${data.risk_score ?? "—"} / 100`,
      `综合置信度：${formatConfidence(data.confidence)}`,
      `检测耗时：${data.processing_ms ?? "—"} ms`,
      `请求编号：${data.request_id || "—"}`,
      "",
      `摘要：${data.summary || "—"}`,
      "",
      "疑似原因与证据",
      evidence || "暂无具体证据",
      "",
      "检测来源",
      detectors || "暂无来源状态",
      "",
      "处置建议",
      recommendations || "- 请结合来源和上下文进行人工核验。",
      warnings ? `\n\n检测提示\n${warnings}` : "",
    ].join("\n");
  }

  async function copyReport() {
    const report = reportText();
    if (!report) return;
    try {
      await navigator.clipboard.writeText(report);
      showToast("检测报告已复制");
    } catch {
      const helper = document.createElement("textarea");
      helper.value = report;
      helper.setAttribute("readonly", "");
      helper.style.position = "fixed";
      helper.style.opacity = "0";
      document.body.appendChild(helper);
      helper.select();
      const copied = document.execCommand("copy");
      helper.remove();
      showToast(copied ? "检测报告已复制" : "复制失败，请手动选择报告内容");
    }
  }

  function exportReport() {
    const report = reportText();
    if (!report) return;
    const blob = new Blob([report], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const stamp = new Date().toISOString().slice(0, 10).replaceAll("-", "");
    link.href = url;
    link.download = `phishguard-report-${stamp}.txt`;
    link.click();
    URL.revokeObjectURL(url);
    showToast("检测报告已导出");
  }

  function fillSample() {
    const sample = sampleCases[state.mode];
    if (!sample) {
      showToast("图片检测请直接上传一张截图");
      return;
    }
    clearFormError();
    if (state.mode === "text") {
      elements.textContent.value = sample;
      elements.textCount.textContent = `${sample.length.toLocaleString("zh-CN")} / 100,000`;
    } else if (state.mode === "url") {
      elements.urlContent.value = sample;
    } else if (state.mode === "html") {
      elements.htmlContent.value = sample;
      elements.htmlSourceUrl.value = "https://portal.sdu.edu.cn/login";
    }
    invalidateResult();
    showToast("已填入测试案例，可直接开始检测");
  }

  function invalidateResult() {
    if (state.status === "analyzing") return;
    state.lastRequest = null;
    if (state.lastResult || state.status === "success" || state.status === "error") {
      state.lastResult = null;
      setStatus("idle");
      setResultTag("待检测");
      showResultView("empty");
      updateReportButtons();
    }
  }

  function clearAll() {
    elements.textContent.value = "";
    elements.urlContent.value = "";
    elements.htmlContent.value = "";
    elements.htmlSourceUrl.value = "";
    elements.textFile.value = "";
    elements.htmlFile.value = "";
    elements.textFileName.textContent = "也可以直接粘贴正文";
    elements.htmlFileName.textContent = "尚未选择文件";
    elements.textCount.textContent = "0 / 100,000";
    const emailType = $("input[name=source_type][value=email]");
    if (emailType) emailType.checked = true;
    $$(".type-option").forEach((label) => label.classList.toggle("is-selected", label.querySelector("input").checked));
    resetImage();
    state.htmlFile = null;
    state.lastRequest = null;
    state.lastResult = null;
    state.analysisRun += 1;
    clearFormError();
    setStatus("idle");
    setResultTag("待检测");
    showResultView("empty");
    updateReportButtons();
    showToast("已清空当前内容");
  }

  function resetImage() {
    if (state.imagePreviewUrl) URL.revokeObjectURL(state.imagePreviewUrl);
    state.imagePreviewUrl = null;
    state.imageFile = null;
    state.imageOcrText = "";
    state.imageOcrConfidence = null;
    elements.imageFile.value = "";
    elements.imagePreviewRow.hidden = true;
  }

  function addRipple(event) {
    const button = event.currentTarget;
    const rect = button.getBoundingClientRect();
    const ripple = document.createElement("span");
    ripple.className = "ripple";
    ripple.style.left = `${event.clientX - rect.left}px`;
    ripple.style.top = `${event.clientY - rect.top}px`;
    button.appendChild(ripple);
    window.setTimeout(() => ripple.remove(), 650);
  }

  function selectImage(file) {
    if (!file) return;
    const allowed = ["image/png", "image/jpeg", "image/webp"].includes(file.type) || /\.(png|jpe?g|webp)$/i.test(file.name);
    if (!allowed) { showFormError("图片格式不受支持，请选择 PNG、JPG、JPEG 或 WEBP 文件。"); return; }
    if (file.size > 2 * 1024 * 1024) { showFormError("图片超过 2 MB，请压缩后重新选择。"); return; }
    clearFormError();
    state.imageFile = file;
    state.imageOcrText = "";
    state.imageOcrConfidence = null;
    if (state.imagePreviewUrl) URL.revokeObjectURL(state.imagePreviewUrl);
    state.imagePreviewUrl = URL.createObjectURL(file);
    elements.imagePreview.src = state.imagePreviewUrl;
    elements.imageFileName.textContent = file.name;
    elements.imageFileSize.textContent = formatBytes(file.size);
    elements.imagePreviewRow.hidden = false;
    invalidateResult();
  }

  $$(".mode-card").forEach((button) => button.addEventListener("click", () => setView(button.dataset.mode)));
  $$("input[name=source_type]").forEach((input) => input.addEventListener("change", (event) => {
    $$(".type-option").forEach((label) => label.classList.toggle("is-selected", label.querySelector("input").checked));
    invalidateResult();
  }));
  elements.textContent.addEventListener("input", () => { elements.textCount.textContent = `${elements.textContent.value.length.toLocaleString("zh-CN")} / 100,000`; clearFormError(); invalidateResult(); });
  elements.urlContent.addEventListener("input", () => { clearFormError(); invalidateResult(); });
  elements.htmlContent.addEventListener("input", () => { clearFormError(); invalidateResult(); });
  elements.htmlSourceUrl.addEventListener("input", () => { clearFormError(); invalidateResult(); });
  elements.textFile.addEventListener("change", async () => {
    const file = elements.textFile.files[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { showFormError("文本文件超过 2 MB，请缩短后重新选择。"); return; }
    try {
      const content = await file.text();
      if (content.length > 100000) { showFormError("文本内容超过 100,000 个字符，请缩短后重试。"); return; }
      elements.textContent.value = content;
      elements.textFileName.textContent = file.name;
      elements.textCount.textContent = `${content.length.toLocaleString("zh-CN")} / 100,000`;
      clearFormError();
      invalidateResult();
    } catch { showFormError("读取文本文件失败，请重新选择。"); }
  });
  elements.htmlFile.addEventListener("change", async () => {
    const file = elements.htmlFile.files[0];
    if (!file) return;
    state.htmlFile = file;
    elements.htmlFileName.textContent = file.name;
    try { elements.htmlContent.value = await file.text(); clearFormError(); invalidateResult(); } catch { showFormError("读取 HTML 文件失败，请重新选择。"); }
  });
  elements.imageFile.addEventListener("change", () => selectImage(elements.imageFile.files[0]));
  ["dragenter", "dragover"].forEach((eventName) => elements.imageDropzone.addEventListener(eventName, (event) => { event.preventDefault(); elements.imageDropzone.classList.add("is-dragging"); }));
  ["dragleave", "drop"].forEach((eventName) => elements.imageDropzone.addEventListener(eventName, (event) => { event.preventDefault(); elements.imageDropzone.classList.remove("is-dragging"); }));
  elements.imageDropzone.addEventListener("drop", (event) => selectImage(event.dataTransfer.files[0]));
  $("#remove-image").addEventListener("click", () => { resetImage(); invalidateResult(); });
  $$(".mode-card, .primary-button, .secondary-button").forEach((button) => button.addEventListener("click", addRipple));
  elements.form.addEventListener("submit", (event) => { event.preventDefault(); if (state.status !== "analyzing") runAnalysis(); });
  elements.retry.addEventListener("click", () => { if (state.lastRequest) runAnalysis({ reuseLastRequest: true }); else runAnalysis(); });
  elements.sampleButton.addEventListener("click", fillSample);
  elements.clearInputButton.addEventListener("click", clearAll);
  elements.copyReport.addEventListener("click", copyReport);
  elements.exportReport.addEventListener("click", exportReport);
  elements.rerun.addEventListener("click", () => { if (state.lastRequest) runAnalysis({ reuseLastRequest: true }); });

  window.addEventListener("scroll", () => { $(".topbar").classList.toggle("is-scrolled", window.scrollY > 8); }, { passive: true });
  setView("text");
  setStatus("idle");
  showResultView("empty");
  updateReportButtons();
})();
