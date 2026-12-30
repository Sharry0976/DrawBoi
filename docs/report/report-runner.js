/**
 * DrawBoi Browser Test & Report Runner
 * Works directly when served via `python -m http.server` on localhost.
 * Executes test suites, renders structured reports (What Was Tested,
 * What We Found, What Needs To Be Updated), and exports Markdown/HTML.
 */

export async function runTestReport(config) {
  const results = [];
  const startedAt = new Date();

  for (const testCase of config.tests) {
    const t0 = performance.now();
    try {
      const outcome = await testCase.run();
      const durationMs = Math.round(performance.now() - t0);
      results.push({
        name: testCase.name,
        category: testCase.category || "General",
        status: outcome?.status || "pass", // "pass" | "fail" | "warn" | "info"
        details: outcome?.details || "Passed",
        durationMs
      });
    } catch (err) {
      const durationMs = Math.round(performance.now() - t0);
      results.push({
        name: testCase.name,
        category: testCase.category || "General",
        status: "fail",
        details: err?.message || String(err),
        durationMs
      });
    }
  }

  const counts = {
    total: results.length,
    pass: results.filter((r) => r.status === "pass").length,
    fail: results.filter((r) => r.status === "fail").length,
    warn: results.filter((r) => r.status === "warn").length,
    info: results.filter((r) => r.status === "info").length
  };

  const overallStatus =
    counts.fail > 0 ? "fail" : counts.warn > 0 ? "warn" : "pass";

  const reportData = {
    stepId: config.stepId,
    title: config.title,
    date: startedAt.toISOString(),
    environment: `${window.location.origin} (${navigator.userAgent.split(" ").slice(-1)[0]})`,
    overallStatus,
    counts,
    results,
    findings: [...(config.findings || [])],
    updatesNeeded: [...(config.updatesNeeded || [])]
  };

  // Automatically record any failed or warned tests into Findings & Updates Needed
  for (const r of results) {
    if (r.status === "fail") {
      reportData.findings.push(`[FAIL] ${r.name}: ${r.details}`);
      reportData.updatesNeeded.push(`Fix failing check: ${r.name}`);
    } else if (r.status === "warn") {
      reportData.findings.push(`[WARN] ${r.name}: ${r.details}`);
    }
  }

  renderReportUI(reportData);
  return reportData;
}

export function buildMarkdownReport(report) {
  const lines = [
    `# Test Report — ${report.stepId}: ${report.title}`,
    "",
    `- **Generated:** ${report.date}`,
    `- **Environment:** ${report.environment}`,
    `- **Overall Status:** ${report.overallStatus.toUpperCase()} (${report.counts.pass}/${report.counts.total} passed, ${report.counts.warn} warnings, ${report.counts.fail} failed)`,
    "",
    "---",
    "",
    "## 1. What Was Tested",
    "",
    "| Test Case | Category | Status | Details | Duration |",
    "| :--- | :--- | :--- | :--- | :--- |"
  ];

  for (const r of report.results) {
    lines.push(
      `| ${r.name} | ${r.category} | ${r.status.toUpperCase()} | ${r.details.replace(/\|/g, "\\|")} | ${r.durationMs}ms |`
    );
  }

  lines.push("", "## 2. What We Found", "");
  if (report.findings.length === 0) {
    lines.push("- No issues found.");
  } else {
    for (const f of report.findings) lines.push(`- ${f}`);
  }

  lines.push("", "## 3. What Needs To Be Updated", "");
  if (report.updatesNeeded.length === 0) {
    lines.push("- No updates needed for this step.");
  } else {
    for (const u of report.updatesNeeded) lines.push(`- [ ] ${u}`);
  }

  lines.push("");
  return lines.join("\n");
}

function renderReportUI(report) {
  const summaryEl = document.getElementById("summary-stats");
  const testsBody = document.getElementById("tests-tbody");
  const findingsEl = document.getElementById("findings-list");
  const updatesEl = document.getElementById("updates-list");
  const mdPreviewEl = document.getElementById("md-preview");
  const statusBadgeEl = document.getElementById("overall-badge");

  if (statusBadgeEl) {
    statusBadgeEl.className = `badge badge-${report.overallStatus}`;
    statusBadgeEl.textContent = report.overallStatus.toUpperCase();
  }

  if (summaryEl) {
    summaryEl.replaceChildren(
      statCard("Total Checks", String(report.counts.total)),
      statCard("Passed", String(report.counts.pass)),
      statCard("Warnings / Info", String(report.counts.warn + report.counts.info)),
      statCard("Failed", String(report.counts.fail))
    );
  }

  if (testsBody) {
    const rows = report.results.map((r) => {
      const tr = document.createElement("tr");
      const tdName = document.createElement("td");
      tdName.textContent = r.name;
      const tdCat = document.createElement("td");
      tdCat.textContent = r.category;
      const tdStatus = document.createElement("td");
      const badge = document.createElement("span");
      badge.className = `badge badge-${r.status}`;
      badge.textContent = r.status.toUpperCase();
      tdStatus.appendChild(badge);
      const tdDetails = document.createElement("td");
      tdDetails.textContent = r.details;
      const tdTime = document.createElement("td");
      tdTime.textContent = `${r.durationMs} ms`;
      tr.append(tdName, tdCat, tdStatus, tdDetails, tdTime);
      return tr;
    });
    testsBody.replaceChildren(...rows);
  }

  renderList(findingsEl, report.findings, "No issues found.");
  renderList(updatesEl, report.updatesNeeded, "No updates needed.");

  const md = buildMarkdownReport(report);
  if (mdPreviewEl) mdPreviewEl.textContent = md;

  const copyBtn = document.getElementById("copy-md-btn");
  if (copyBtn) {
    copyBtn.onclick = async () => {
      await navigator.clipboard.writeText(md);
      copyBtn.textContent = "Copied Markdown!";
      setTimeout(() => (copyBtn.textContent = "Copy Markdown Report"), 1800);
    };
  }

  const downloadMdBtn = document.getElementById("download-md-btn");
  if (downloadMdBtn) {
    downloadMdBtn.onclick = () => {
      downloadFile(`${report.stepId}.md`, md, "text/markdown");
    };
  }
}

function statCard(label, value) {
  const card = document.createElement("div");
  card.className = "stat-card";
  const lbl = document.createElement("div");
  lbl.className = "stat-label";
  lbl.textContent = label;
  const val = document.createElement("div");
  val.className = "stat-value";
  val.textContent = value;
  card.append(lbl, val);
  return card;
}

function renderList(el, items, emptyText) {
  if (!el) return;
  if (!items.length) {
    const li = document.createElement("li");
    li.textContent = emptyText;
    el.replaceChildren(li);
    return;
  }
  el.replaceChildren(
    ...items.map((text) => {
      const li = document.createElement("li");
      li.textContent = text;
      return li;
    })
  );
}

function downloadFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
