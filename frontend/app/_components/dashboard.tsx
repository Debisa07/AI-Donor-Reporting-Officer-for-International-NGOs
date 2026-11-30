"use client";

import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { api, ApiError, clearDemoAccess, hasDemoAccess, loginToDemo } from "@/lib/api";

type GlyphProps = {
  size?: number;
  className?: string;
  strokeWidth?: number;
  "aria-hidden"?: React.AriaAttributes["aria-hidden"];
};

function createGlyph(mark: string) {
  return function TextGlyph({ size = 16, className, "aria-hidden": ariaHidden = true }: GlyphProps) {
    return <span className={`glyph ${className || ""}`} style={{ fontSize: size }} aria-hidden={ariaHidden}>{mark}</span>;
  };
}

const Activity = createGlyph("A");
const AlertCircle = createGlyph("!");
const ArrowDownToLine = createGlyph("↓");
const ArrowLeft = createGlyph("←");
const ArrowRight = createGlyph("→");
const ArrowUpRight = createGlyph("↗");
const CalendarDays = createGlyph("D");
const Check = createGlyph("✓");
const CheckCheck = createGlyph("✓");
const CheckCircle2 = createGlyph("OK");
const ChevronDown = createGlyph("⌄");
const CircleHelp = createGlyph("?");
const Clock3 = createGlyph("◷");
const FileCheck2 = createGlyph("DOC");
const FileText = createGlyph("DOC");
const Filter = createGlyph("≡");
const Inbox = createGlyph("—");
const Landmark = createGlyph("G");
const LayoutDashboard = createGlyph("OV");
const LoaderCircle = createGlyph("◌");
const LockKeyhole = createGlyph("P");
const Menu = createGlyph("≡");
const MessageSquareText = createGlyph("Q");
const MoreHorizontal = createGlyph("···");
const Plus = createGlyph("+");
const Search = createGlyph("⌕");
const Send = createGlyph("↑");
const Settings2 = createGlyph("S");
const ShieldCheck = createGlyph("✓");
const Upload = createGlyph("↑");
const UsersRound = createGlyph("OF");
const XCircle = createGlyph("×");
const X = createGlyph("×");

type View = "overview" | "reports" | "quality" | "approvals" | "grants" | "activity" | "integrations";
type Grant = {
  _id: string;
  title: string;
  funder: string;
  projectName: string;
  period: string;
  dueDate: string;
  status: string;
  profile: string;
  region: string;
  readiness: number;
};
type Issue = {
  _id: string;
  type: string;
  severity: "High" | "Medium" | "Low";
  office: string;
  title: string;
  description: string;
  affectedRecords: string[];
  status: string;
};
type Message = {
  _id: string;
  purpose: string;
  office: string;
  recipient: string;
  subject: string;
  body: string;
  status: "Proposed" | "Approved" | "Rejected" | "Sent";
};
type Compliance = { label: string; passed: boolean; detail: string };
type ReportSection = {
  sectionId: string;
  title: string;
  text: string;
  status: "Ready" | "Needs review";
  sourceReferences: string[];
  evidence?: {
    indicatorCode: string;
    indicatorName: string;
    actual: number;
    target: number;
    unit: string;
    formula: string;
    sourceSubmissionIds: string[];
  }[];
};
type Report = {
  _id: string;
  title: string;
  period: string;
  status: "Draft" | "In review" | "Approved" | "Sent";
  sections: ReportSection[];
  grounding: { passed: boolean; unverified: string[] };
  compliance: Compliance[];
  generatedWith: string;
  grantId: Grant | string;
  updatedAt: string;
};
type Indicator = {
  _id: string;
  code: string;
  name: string;
  unit: string;
  actual: number;
  target: number;
  formula: string;
  percentageAchieved: number;
  validatedSubmissionCount: number;
  sourceSubmissionIds: string[];
  disaggregations: {
    byOffice?: Record<string, number>;
    byAgeBand?: Record<string, number>;
    bySex?: Record<string, number>;
  };
};
type AuditEntry = {
  _id: string;
  actor: string;
  action: string;
  entityType: string;
  details: Record<string, unknown>;
  createdAt: string;
};
type DashboardPayload = {
  metrics: {
    activeGrants: number;
    openIssues: number;
    pendingApprovals: number;
    averageReadiness: number;
    dueSoon: number;
  };
  grants: Grant[];
  reports: Report[];
  recentActivity: AuditEntry[];
};
type ChatMessage = { role: "user" | "assistant"; text: string };
type IntegrationStatus = { id: string; name: string; status: string; simulated: boolean };

const navItems: { id: View; label: string; icon: typeof LayoutDashboard }[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "reports", label: "Reports", icon: FileText },
  { id: "quality", label: "Data quality", icon: ShieldCheck },
  { id: "approvals", label: "Approvals", icon: CheckCheck },
  { id: "grants", label: "Grants", icon: Landmark },
  { id: "activity", label: "Activity log", icon: Activity },
  { id: "integrations", label: "Integrations", icon: Settings2 }
];

function dateLabel(value?: string) {
  if (!value) return "Date not set";
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(new Date(value));
}

function daysUntil(value: string) {
  return Math.ceil((new Date(value).getTime() - Date.now()) / 86400000);
}

function percent(value: number, target: number) {
  return target > 0 ? Math.min(100, Math.round((value / target) * 100)) : 0;
}

function shortAction(value: string) {
  return value.replaceAll("_", " ");
}

export default function Dashboard() {
  const [view, setView] = useState<View>("overview");
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [integrationStatuses, setIntegrationStatuses] = useState<IntegrationStatus[]>([]);
  const [accessRequired, setAccessRequired] = useState(false);
  const [accessPassword, setAccessPassword] = useState("");
  const [accessError, setAccessError] = useState("");
  const [accessBusy, setAccessBusy] = useState(false);
  const [selectedGrant, setSelectedGrant] = useState<Grant | null>(null);
  const [indicators, setIndicators] = useState<Indicator[]>([]);
  const [selectedReport, setSelectedReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [showReportForm, setShowReportForm] = useState(false);
  const [reportGrantId, setReportGrantId] = useState("");
  const [reportFilter, setReportFilter] = useState<"All reports" | "Drafts" | "Approved">("All reports");
  const [qualityFilter, setQualityFilter] = useState("Open");
  const [searchValue, setSearchValue] = useState("");
  const [chatText, setChatText] = useState("");
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatOpen, setChatOpen] = useState(false);

  const loadData = useCallback(async () => {
    setError("");
    try {
      const auth = await api<{ required: boolean }>("/auth/status");
      if (auth.required && !hasDemoAccess()) {
        setAccessRequired(true);
        return;
      }
      const [dashboardData, issueData, messageData, reportData, integrationData] = await Promise.all([
        api<DashboardPayload>("/dashboard"),
        api<{ issues: Issue[] }>("/issues?status=all"),
        api<{ messages: Message[] }>("/messages"),
        api<{ reports: Report[] }>("/reports"),
        api<{ integrations: IntegrationStatus[] }>("/integrations")
      ]);
      setDashboard(dashboardData);
      setIssues(issueData.issues);
      setMessages(messageData.messages);
      setReports(reportData.reports);
      setIntegrationStatuses(integrationData.integrations);
    } catch (loadError) {
      if (loadError instanceof ApiError && loadError.status === 401) {
        clearDemoAccess();
        setAccessRequired(true);
        return;
      }
      setError(loadError instanceof Error ? loadError.message : "The dashboard could not be loaded.");
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setChatOpen((open) => !open);
      }
      if (event.key === "Escape") {
        setChatOpen(false);
        setSidebarOpen(false);
      }
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  const runAction = async (action: () => Promise<void>, successMessage?: string) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      if (successMessage) setNotice(successMessage);
      await loadData();
    } catch (actionError) {
      setError(actionError instanceof ApiError ? actionError.message : actionError instanceof Error ? actionError.message : "The action could not be completed.");
    } finally {
      setBusy(false);
    }
  };

  const openGrant = useCallback(async (grant: Grant) => {
    setBusy(true);
    setError("");
    try {
      const result = await api<{ indicators: Indicator[] }>(`/grants/${grant._id}/indicators`);
      setSelectedGrant(grant);
      setIndicators(result.indicators);
      setView("grants");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Grant indicators could not be loaded.");
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (view === "grants" && dashboard?.grants[0] && !selectedGrant) {
      void openGrant(dashboard.grants[0]);
    }
  }, [dashboard, openGrant, selectedGrant, view]);

  const createReport = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!reportGrantId) return;
    await runAction(async () => {
      const result = await api<{ report: Report }>("/reports", {
        method: "POST",
        body: JSON.stringify({ grantId: reportGrantId })
      });
      setSelectedReport(result.report);
      setShowReportForm(false);
    }, "Draft created from verified indicator totals.");
  };

  const openReport = async (id: string) => {
    setBusy(true);
    setError("");
    try {
      const result = await api<{ report: Report }>(`/reports/${id}`);
      setSelectedReport(result.report);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "The report could not be opened.");
    } finally {
      setBusy(false);
    }
  };

  const visibleIssues = useMemo(() => {
    const filtered = qualityFilter === "Open" ? issues.filter((item) => item.status === "Open") : issues.filter((item) => item.status === "Resolved");
    const query = searchValue.trim().toLowerCase();
    return query ? filtered.filter((item) => `${item.title} ${item.office} ${item.description}`.toLowerCase().includes(query)) : filtered;
  }, [issues, qualityFilter, searchValue]);

  const pendingMessages = messages.filter((message) => message.status === "Proposed");
  const activeGrant = selectedGrant || dashboard?.grants[0] || null;

  const uploadCsv = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const body = new FormData();
    body.append("file", file);
    if (activeGrant?._id) body.append("grantId", activeGrant._id);
    await runAction(async () => {
      const result = await api<{ imported: number }>("/uploads/csv", { method: "POST", body });
      setNotice(`${result.imported} submissions imported. Personal-data columns are not accepted.`);
    }, undefined);
    event.target.value = "";
  };

  const downloadReport = async (format: "docx" | "pdf") => {
    if (!selectedReport) return;
    try {
      setBusy(true);
      const response = await api<Response>(`/reports/${selectedReport._id}/export?format=${format}`);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${selectedReport.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.${format}`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : "The report could not be exported.");
    } finally {
      setBusy(false);
    }
  };

  const runIntegrationTest = (provider: string, simulated: boolean) => runAction(async () => {
    const endpoint = provider === "kobo" && !simulated
      ? "/integrations/kobo/test"
      : `/integrations/${provider}/demo-test`;
    const result = await api<{ summary: string }>(endpoint, {
      method: "POST",
      body: JSON.stringify({})
    });
    setNotice(result.summary);
  });

  const sendChat = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const message = chatText.trim();
    if (!message) return;
    setChatMessages((current) => [...current, { role: "user", text: message }]);
    setChatText("");
    try {
      const result = await api<{ reply: string }>("/assistant/chat", { method: "POST", body: JSON.stringify({ message }) });
      setChatMessages((current) => [...current, { role: "assistant", text: result.reply }]);
    } catch (chatError) {
      setChatMessages((current) => [...current, { role: "assistant", text: chatError instanceof Error ? chatError.message : "The assistant is unavailable." }]);
    }
  };

  const submitAccessPassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAccessBusy(true);
    setAccessError("");
    try {
      await loginToDemo(accessPassword);
      setAccessRequired(false);
      setAccessPassword("");
      await loadData();
    } catch (loginError) {
      setAccessError(loginError instanceof Error ? loginError.message : "Could not unlock this demo.");
    } finally {
      setAccessBusy(false);
    }
  };

  const showView = (nextView: View) => {
    setSelectedReport(null);
    setSelectedGrant(null);
    setView(nextView);
    setSidebarOpen(false);
    setError("");
  };

  const pageTitle = selectedReport ? "Report review" : navItems.find((item) => item.id === view)?.label || "Overview";

  if (accessRequired) {
    return <AccessGate password={accessPassword} setPassword={setAccessPassword} error={accessError} busy={accessBusy} onSubmit={submitAccessPassword} />;
  }

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <aside className={`sidebar ${sidebarOpen ? "sidebar--open" : ""}`}>
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">RP</div>
          <span>ReportPilot</span>
          <button className="icon-button sidebar-close" aria-label="Close navigation" onClick={() => setSidebarOpen(false)}><X size={18} /></button>
        </div>
        <div className="workspace-switcher">
          <div className="workspace-avatar">W</div>
          <div className="workspace-copy"><strong>Water for All</strong><span>NGO workspace</span></div>
          <ChevronDown size={15} aria-hidden="true" />
        </div>
        <div className="sidebar-label">Workspace</div>
        <nav className="side-nav" aria-label="Main navigation">
          {navItems.map(({ id, label, icon: Icon }) => (
            <button key={id} className={`nav-item ${view === id && !selectedReport ? "nav-item--active" : ""}`} aria-current={view === id && !selectedReport ? "page" : undefined} onClick={() => showView(id)}>
              <Icon size={17} strokeWidth={1.9} aria-hidden="true" />
              <span>{label}</span>
              {id === "quality" && (dashboard?.metrics.openIssues || 0) > 0 && <span className="nav-count">{dashboard?.metrics.openIssues}</span>}
              {id === "approvals" && pendingMessages.length > 0 && <span className="nav-count nav-count--orange">{pendingMessages.length}</span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="privacy-card">
            <LockKeyhole size={16} aria-hidden="true" />
            <div><strong>Privacy-first AI</strong><span>Beneficiary data stays private.</span></div>
          </div>
          <button className="profile-button">
            <div className="profile-avatar">D</div>
            <span className="profile-copy"><strong>Debisa</strong><small>Reporting officer</small></span>
            <MoreHorizontal size={18} aria-hidden="true" />
          </button>
        </div>
      </aside>
      {sidebarOpen && <button className="sidebar-scrim" aria-label="Close navigation" onClick={() => setSidebarOpen(false)} />}

      <div className="main-shell">
        <header className="topbar">
          <div className="topbar-left">
            <button className="icon-button mobile-menu" aria-label="Open navigation" onClick={() => setSidebarOpen(true)}><Menu size={19} /></button>
            {selectedReport && <button className="back-button" onClick={() => setSelectedReport(null)}><ArrowLeft size={16} /> Reports</button>}
            {!selectedReport && <span className="breadcrumb">Workspace <span>/</span> {pageTitle}</span>}
          </div>
          <div className="topbar-actions">
            <div className="sync-status"><span className="status-dot" /> Synthetic demo data</div>
            <button className="notification-button" aria-label="Open approvals" onClick={() => showView("approvals")}>Approvals{pendingMessages.length > 0 && <span>{pendingMessages.length}</span>}</button>
            <div className="top-avatar" aria-label="Debisa">D</div>
          </div>
        </header>

        <main className="content" id="main-content">
          {error && <div className="alert alert--error" role="alert"><AlertCircle size={17} /><span>{error}</span><button aria-label="Dismiss error" onClick={() => setError("")}><X size={16} /></button></div>}
          {notice && <div className="alert alert--success" role="status"><CheckCircle2 size={17} /><span>{notice}</span><button aria-label="Dismiss message" onClick={() => setNotice("")}><X size={16} /></button></div>}
          {!dashboard && !error ? <LoadingState /> : selectedReport ? (
            <ReportReview
              report={selectedReport}
              busy={busy}
              onSaveSection={async (sectionId, text) => {
                await runAction(async () => {
                  const result = await api<{ report: Report }>(`/reports/${selectedReport._id}/sections/${sectionId}`, {
                    method: "PATCH",
                    body: JSON.stringify({ text })
                  });
                  setSelectedReport(result.report);
                }, "Section saved. Grounding was checked again.");
              }}
              onApprove={async () => {
                await runAction(async () => {
                  const result = await api<{ report: Report }>(`/reports/${selectedReport._id}/approve`, { method: "POST", body: JSON.stringify({ approvedBy: "Reporting officer" }) });
                  setSelectedReport(result.report);
                }, "Report approved. Export is available; sending is not configured.");
              }}
              mockMode={integrationStatuses.some((item) => item.id === "gmail" && item.simulated)}
              onSendMock={async () => {
                await runAction(async () => {
                  const result = await api<{ report: Report; delivered: boolean }>(`/reports/${selectedReport._id}/send`, { method: "POST", body: JSON.stringify({}) });
                  setSelectedReport(result.report);
                }, "Mock send recorded. No email was delivered.");
              }}
              onExport={downloadReport}
            />
          ) : (
            <>
              {view === "overview" && dashboard && (
                <Overview
                  dashboard={dashboard}
                  issues={issues}
                  busy={busy}
                  onRunAutomation={() => runAction(async () => {
                    const result = await api<{ grantsProcessed: number; findings: number; created: number }>("/automation/run", {
                      method: "POST",
                      body: JSON.stringify({})
                    });
                    setNotice(`Automation checked ${result.grantsProcessed} grants and found ${result.findings} quality items; ${result.created} new ${result.created === 1 ? "issue was" : "issues were"} added.`);
                  })}
                  onNavigate={showView}
                  onOpenGrant={openGrant}
                  onResolve={(issue) => runAction(async () => {
                    await api(`/issues/${issue._id}/resolve`, { method: "PATCH", body: JSON.stringify({}) });
                  }, "Issue marked as resolved.")}
                  onOpenReport={openReport}
                />
              )}
              {view === "reports" && dashboard && (
                <ReportsView
                  grants={dashboard.grants}
                  reports={reports}
                  showForm={showReportForm}
                  setShowForm={setShowReportForm}
                  grantId={reportGrantId}
                  setGrantId={setReportGrantId}
                  reportFilter={reportFilter}
                  setReportFilter={setReportFilter}
                  onCreate={createReport}
                  onOpen={openReport}
                />
              )}
              {view === "quality" && (
                <QualityView
                  issues={visibleIssues}
                  total={issues.filter((issue) => issue.status === "Open").length}
                  filter={qualityFilter}
                  setFilter={setQualityFilter}
                  search={searchValue}
                  setSearch={setSearchValue}
                  busy={busy}
                  onResolve={(issue) => runAction(async () => {
                    await api(`/issues/${issue._id}/resolve`, { method: "PATCH", body: JSON.stringify({}) });
                  }, "Issue marked as resolved.")}
                  onDraftRequest={(issue) => {
                    void runAction(async () => {
                      await api(`/issues/${issue._id}/draft-message`, { method: "POST", body: JSON.stringify({}) });
                    }, "A follow-up draft is waiting in the approval queue.");
                    showView("approvals");
                  }}
                  onOpenApprovals={() => showView("approvals")}
                />
              )}
              {view === "approvals" && (
                <ApprovalsView
                  messages={messages.filter((message) => message.status === "Proposed" || message.status === "Approved")}
                  busy={busy}
                  onApprove={(message) => runAction(async () => {
                    await api(`/messages/${message._id}/approve`, { method: "PATCH", body: JSON.stringify({ approvedBy: "Reporting officer" }) });
                  }, "Message approved. It has not been sent.")}
                  onReject={(message) => runAction(async () => {
                    await api(`/messages/${message._id}/reject`, { method: "PATCH", body: JSON.stringify({}) });
                  }, "Message rejected.")}
                  onSendMock={(message) => runAction(async () => {
                    await api(`/messages/${message._id}/send`, { method: "POST", body: JSON.stringify({}) });
                  }, "Mock send recorded. No email was delivered.")}
                />
              )}
              {view === "grants" && dashboard && (
                <GrantsView
                  grants={dashboard.grants}
                  selected={selectedGrant}
                  indicators={indicators}
                  busy={busy}
                  onSelect={openGrant}
                  onRecompute={(grant) => runAction(async () => {
                    const result = await api<{ indicators: Indicator[] }>(`/grants/${grant._id}/indicators/recompute`, { method: "POST", body: JSON.stringify({}) });
                    setSelectedGrant(grant);
                    setIndicators(result.indicators);
                  }, "Indicator totals recomputed from validated submissions.")}
                />
              )}
              {view === "activity" && <ActivityView activity={dashboard?.recentActivity || []} />}
              {view === "integrations" && <IntegrationsView grants={dashboard?.grants || []} activeGrant={activeGrant} integrationStatuses={integrationStatuses} busy={busy} onUpload={uploadCsv} onTest={runIntegrationTest} />}
            </>
          )}
          <footer className="app-footer"><span>ReportPilot <span className="footer-dot">·</span> Synthetic demonstration data</span><button onClick={() => setChatOpen(true)}><CircleHelp size={15} /> Help</button></footer>
        </main>
      </div>

      <div className={`assistant-dock ${chatOpen ? "assistant-dock--open" : ""}`}>
        {chatOpen && (
          <div className="chat-panel">
            <div className="chat-panel-head"><div className="assistant-avatar" aria-hidden="true">RP</div><div><strong>Reporting assistant</strong><span>Uses verified workspace data</span></div><button className="icon-button" aria-label="Close assistant" onClick={() => setChatOpen(false)}><X size={17} /></button></div>
            <div className="chat-messages">
              {chatMessages.length === 0 && <div className="chat-intro"><p>Ask about reporting readiness or current data gaps.</p><div className="suggestions"><button onClick={() => setChatText("What reports are due soon?")}>What reports are due soon?</button><button onClick={() => setChatText("List the open data gaps")}>List open data gaps</button></div></div>}
              {chatMessages.map((message, index) => <div key={`${message.role}-${index}`} className={`chat-bubble chat-bubble--${message.role}`}>{message.text}</div>)}
            </div>
            <form className="chat-form" onSubmit={sendChat}><label className="sr-only" htmlFor="assistant-prompt">Ask the reporting assistant</label><input id="assistant-prompt" value={chatText} onChange={(event) => setChatText(event.target.value)} placeholder="Ask about your reports…" /><button aria-label="Send request" disabled={!chatText.trim()}><Send size={16} /></button></form>
          </div>
        )}
        {!chatOpen && <button className="assistant-trigger" aria-label="Open reporting assistant" onClick={() => setChatOpen(true)}><span className="assistant-avatar" aria-hidden="true">RP</span><span>Ask about your reports</span><span className="assistant-shortcut">⌘ K</span><ArrowUpRight size={16} /></button>}
      </div>
    </div>
  );
}

function LoadingState() {
  return <div className="loading-state"><LoaderCircle size={22} className="spin" /><span>Connecting to your reporting workspace…</span></div>;
}

function AccessGate({
  password, setPassword, error, busy, onSubmit
}: {
  password: string;
  setPassword: (password: string) => void;
  error: string;
  busy: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return <main className="access-gate">
    <form className="access-card" onSubmit={onSubmit}>
      <div className="brand-mark" aria-hidden="true">RP</div>
      <span className="eyebrow">Private demo workspace</span>
      <h1>Enter demo password</h1>
      <p>This shared demo is protected. Ask the workspace owner for its access password.</p>
      <label htmlFor="demo-access-password">Demo password</label>
      <input id="demo-access-password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
      {error && <div className="alert alert--error" role="alert">{error}</div>}
      <button className="button button--primary" type="submit" disabled={busy}>{busy ? "Checking…" : "Open demo"}</button>
    </form>
  </main>;
}

function PageHeading({ eyebrow, title, description, action }: { eyebrow?: string; title: string; description?: string; action?: React.ReactNode }) {
  return <div className="page-heading"><div>{eyebrow && <div className="eyebrow">{eyebrow}</div>}<h1>{title}</h1>{description && <p>{description}</p>}</div>{action && <div className="page-heading-action">{action}</div>}</div>;
}

function Overview({
  dashboard, issues, busy, onRunAutomation, onNavigate, onOpenGrant, onResolve, onOpenReport
}: {
  dashboard: DashboardPayload;
  issues: Issue[];
  busy: boolean;
  onRunAutomation: () => void;
  onNavigate: (view: View) => void;
  onOpenGrant: (grant: Grant) => void;
  onResolve: (issue: Issue) => void;
  onOpenReport: (id: string) => void;
}) {
  const greeting = new Intl.DateTimeFormat("en", { weekday: "long", month: "long", day: "numeric" }).format(new Date());
  const metrics = [
    { label: "Active grants", value: dashboard.metrics.activeGrants, note: "Across 3 field regions", icon: Landmark, tone: "blue" },
    { label: "Reports due soon", value: dashboard.metrics.dueSoon, note: "Next 30 days", icon: CalendarDays, tone: "orange" },
    { label: "Open data issues", value: dashboard.metrics.openIssues, note: "Need team follow-up", icon: ShieldCheck, tone: "rose" },
    { label: "Awaiting approval", value: dashboard.metrics.pendingApprovals, note: "Drafts ready to review", icon: FileCheck2, tone: "green" }
  ];
  const openIssues = issues.filter((item) => item.status === "Open").slice(0, 4);
  return (
    <>
      <PageHeading eyebrow={greeting} title="Your reporting overview" description="A clear view of what is ready, what needs attention, and what comes next." action={<>
        <button className="button button--secondary" disabled={busy} onClick={onRunAutomation}>{busy ? <LoaderCircle size={16} className="spin" /> : <Activity size={16} />} Run automation</button>
        <button className="button button--primary" onClick={() => onNavigate("reports")}><Plus size={16} /> Create a report</button>
      </>} />
      <section className="metric-grid" aria-label="Portfolio metrics">
        {metrics.map(({ label, value, note, icon: Icon, tone }) => (
          <article className="metric-card" key={label}>
            <div className={`metric-icon metric-icon--${tone}`}><Icon size={17} /></div>
            <div className="metric-label">{label}<span className="metric-help" title={note}>i</span></div>
            <div className="metric-value">{value}</div>
            <div className="metric-note">{note}</div>
          </article>
        ))}
      </section>

      <div className="overview-grid">
        <section className="panel readiness-panel">
          <div className="panel-heading">
            <div><h2>Report readiness</h2><p>Upcoming submissions across your portfolio</p></div>
            <button className="text-button" onClick={() => onNavigate("grants")}>View grants <ArrowRight size={15} /></button>
          </div>
          <div className="readiness-list">
            {dashboard.grants.map((grant) => {
              const days = daysUntil(grant.dueDate);
              return <button className="readiness-row" key={grant._id} onClick={() => onOpenGrant(grant)}>
                <div className="readiness-main"><div className={`funder-mark funder-mark--${grant.status === "At risk" ? "orange" : "blue"}`}><Landmark size={17} /></div><div className="readiness-name"><strong>{grant.title}</strong><span>{grant.funder} <i>·</i> {grant.period}</span></div></div>
                <div className="readiness-progress"><div className="progress-track"><span style={{ width: `${grant.readiness}%` }} /></div><strong>{grant.readiness}%</strong></div>
                <div className="readiness-date"><span className={`status-pill status-pill--${grant.status === "At risk" ? "orange" : "green"}`}>{grant.status}</span><small>{days < 0 ? "Past due" : `Due in ${days} days`}</small></div>
                <ArrowRight className="readiness-arrow" size={16} />
              </button>;
            })}
            {!dashboard.grants.length && <EmptyState title="No grants yet" text="Add a grant to start tracking donor reporting." />}
          </div>
        </section>

        <section className="panel action-panel">
          <div className="panel-heading"><div><h2>Needs your attention</h2><p>Items the agent has held for review</p></div><span className="panel-count">{dashboard.metrics.openIssues}</span></div>
          <div className="attention-list">
            {openIssues.map((issue) => <div className="attention-row" key={issue._id}>
              <span className={`severity-dot severity-dot--${issue.severity.toLowerCase()}`} />
              <div className="attention-copy"><strong>{issue.title}</strong><span>{issue.office}</span></div>
              <button className="resolve-button" aria-label={`Resolve ${issue.title}`} onClick={() => onResolve(issue)}><Check size={15} /></button>
            </div>)}
            {!openIssues.length && <EmptyState title="Nothing waiting" text="New data checks will appear here." />}
          </div>
          {openIssues.length > 0 && <button className="panel-footer-link" onClick={() => onNavigate("quality")}>Open issue inbox <ArrowRight size={14} /></button>}
        </section>
      </div>

      <div className="overview-bottom">
        <section className="panel deadlines-panel">
          <div className="panel-heading"><div><h2>Next deadlines</h2><p>Plan review time before the due date</p></div><CalendarDays size={18} className="panel-heading-icon" /></div>
          <div className="deadline-list">
            {dashboard.grants.slice(0, 3).map((grant) => {
              const days = daysUntil(grant.dueDate);
              return <button className="deadline-row" key={grant._id} onClick={() => onOpenGrant(grant)}>
                <div className={`deadline-date ${days <= 14 ? "deadline-date--urgent" : ""}`}><span>{new Intl.DateTimeFormat("en", { month: "short" }).format(new Date(grant.dueDate))}</span><strong>{new Date(grant.dueDate).getDate()}</strong></div>
                <div className="deadline-copy"><strong>{grant.title}</strong><span>{grant.funder}</span></div>
                <span className="deadline-in">{days < 0 ? "Past due" : `${days}d`}</span>
              </button>;
            })}
            {!dashboard.grants.length && <EmptyState title="No deadlines" text="Report due dates will show here." />}
          </div>
        </section>
        <section className="panel latest-panel">
          <div className="panel-heading"><div><h2>Latest report drafts</h2><p>Continue where your team left off</p></div><button className="text-button" onClick={() => onNavigate("reports")}>All reports <ArrowRight size={15} /></button></div>
          <div className="latest-list">
            {dashboard.reports.map((report) => <button className="latest-row" key={report._id} onClick={() => onOpenReport(report._id)}>
              <div className="file-icon"><FileText size={17} /></div>
              <div><strong>{report.title}</strong><span>Updated {dateLabel(report.updatedAt)}</span></div>
              <span className={`status-pill status-pill--${report.status === "Approved" ? "green" : "blue"}`}>{report.status}</span>
              <ArrowRight size={15} className="latest-arrow" />
            </button>)}
            {!dashboard.reports.length && <EmptyState title="No report drafts" text="Create a draft from verified indicators." />}
          </div>
        </section>
      </div>
    </>
  );
}

function ReportsView({
  grants, reports, showForm, setShowForm, grantId, setGrantId, reportFilter, setReportFilter, onCreate, onOpen
}: {
  grants: Grant[];
  reports: Report[];
  showForm: boolean;
  setShowForm: (show: boolean) => void;
  grantId: string;
  setGrantId: (id: string) => void;
  reportFilter: "All reports" | "Drafts" | "Approved";
  setReportFilter: (filter: "All reports" | "Drafts" | "Approved") => void;
  onCreate: (event: FormEvent<HTMLFormElement>) => void;
  onOpen: (id: string) => void;
}) {
  const filteredReports = reports.filter((report) =>
    reportFilter === "All reports" ||
    (reportFilter === "Drafts" && report.status === "Draft") ||
    (reportFilter === "Approved" && report.status === "Approved")
  );
  return <>
    <PageHeading eyebrow="Donor deliverables" title="Reports" description="Draft, review, and export reports from verified programme data." action={<button className="button button--primary" onClick={() => setShowForm(!showForm)}><Plus size={16} /> Create a report</button>} />
    {showForm && <form className="create-report-card" onSubmit={onCreate}>
      <div className="create-report-icon"><FileText size={19} /></div>
      <div className="create-report-copy"><strong>Start a report draft</strong><span>ReportPilot will use verified indicator totals and your funder profile.</span></div>
      <label className="sr-only" htmlFor="report-grant">Grant</label>
      <select id="report-grant" value={grantId} onChange={(event) => setGrantId(event.target.value)} required><option value="">Select a grant</option>{grants.map((grant) => <option value={grant._id} key={grant._id}>{grant.title} · {grant.period}</option>)}</select>
      <button className="button button--primary" type="submit"><FileCheck2 size={15} /> Draft report</button>
      <button className="icon-button" type="button" aria-label="Close report form" onClick={() => setShowForm(false)}><X size={17} /></button>
    </form>}
    <div className="filter-toolbar">
      <div className="filter-tabs">
        {(["All reports", "Drafts", "Approved"] as const).map((filter) => (
          <button key={filter} className={`filter-tab ${reportFilter === filter ? "filter-tab--active" : ""}`} onClick={() => setReportFilter(filter)}>
            {filter} <b>{filter === "All reports" ? reports.length : reports.filter((report) => report.status === (filter === "Drafts" ? "Draft" : "Approved")).length}</b>
          </button>
        ))}
      </div>
    </div>
    <section className="panel table-panel">
      <div className="data-table-wrap"><table className="data-table">
        <thead><tr><th>Report</th><th>Funder</th><th>Period</th><th>Due date</th><th>Status</th><th>Grounding</th><th><span className="sr-only">Open report</span></th></tr></thead>
        <tbody>
          {filteredReports.map((report) => {
            const grant = typeof report.grantId === "object" ? report.grantId : null;
            return <tr key={report._id} onClick={() => onOpen(report._id)} tabIndex={0} onKeyDown={(event) => { if (event.key === "Enter") onOpen(report._id); }}>
              <td><div className="table-report-name"><span className="table-file-icon"><FileText size={16} /></span><span><strong>{report.title}</strong><small>{report.sections.length} sections</small></span></div></td>
              <td>{grant?.funder || "—"}</td><td>{report.period}</td><td>{grant?.dueDate ? dateLabel(grant.dueDate) : dateLabel(report.updatedAt)}</td>
              <td><span className={`status-pill status-pill--${report.status === "Approved" ? "green" : report.status === "Sent" ? "gray" : "blue"}`}>{report.status}</span></td>
              <td><span className={`grounding-label ${report.grounding?.passed ? "grounding-label--pass" : "grounding-label--review"}`}>{report.grounding?.passed ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}{report.grounding?.passed ? "Verified" : "Review needed"}</span></td>
              <td><ArrowRight size={16} className="table-arrow" /></td>
            </tr>;
          })}
        </tbody>
      </table></div>
      {!filteredReports.length && <EmptyState title={reports.length ? "No reports in this view" : "No reports drafted"} text={reports.length ? "Choose another status filter to see more reports." : "Choose a grant to create the first report from your verified indicator data."} />}
    </section>
  </>;
}

function QualityView({
  issues, total, filter, setFilter, search, setSearch, busy, onResolve, onDraftRequest, onOpenApprovals
}: {
  issues: Issue[];
  total: number;
  filter: string;
  setFilter: (filter: string) => void;
  search: string;
  setSearch: (search: string) => void;
  busy: boolean;
  onResolve: (issue: Issue) => void;
  onDraftRequest: (issue: Issue) => void;
  onOpenApprovals: () => void;
}) {
  return <>
    <PageHeading eyebrow="Data review" title="Data quality inbox" description="Review missing submissions and records that need verification before reporting." action={<button className="button button--secondary" onClick={onOpenApprovals}><MessageSquareText size={16} /> View approval queue</button>} />
    <div className="quality-summary">
      <div className="quality-summary-icon"><ShieldCheck size={20} /></div><div><strong>{total} open data-quality items</strong><span>Prioritized by severity. Resolve only after checking the source data.</span></div>
      <div className="quality-severity"><span><i className="severity-dot severity-dot--high" />High <b>{issues.filter((item) => item.severity === "High").length}</b></span><span><i className="severity-dot severity-dot--medium" />Medium <b>{issues.filter((item) => item.severity === "Medium").length}</b></span></div>
    </div>
    <div className="filter-toolbar">
      <div className="filter-tabs"><button className={`filter-tab ${filter === "Open" ? "filter-tab--active" : ""}`} onClick={() => setFilter("Open")}>Open <b>{total}</b></button><button className={`filter-tab ${filter === "Resolved" ? "filter-tab--active" : ""}`} onClick={() => setFilter("Resolved")}>Resolved</button></div>
      <label className="search-field"><Search size={16} /><span className="sr-only">Search issues</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search issues or offices" /></label>
    </div>
    <div className="issue-list">
      {issues.map((issue) => <article className="issue-card" key={issue._id}>
        <div className={`issue-severity issue-severity--${issue.severity.toLowerCase()}`}><AlertCircle size={17} /><span>{issue.severity}</span></div>
        <div className="issue-main"><div className="issue-title-row"><h2>{issue.title}</h2><span className="issue-type">{shortAction(issue.type)}</span></div><p>{issue.description}</p><div className="issue-meta"><span><UsersRound size={14} /> {issue.office}</span>{issue.affectedRecords.length > 0 && <span><FileText size={14} /> {issue.affectedRecords.length} affected record{issue.affectedRecords.length === 1 ? "" : "s"}</span>}</div></div>
        <div className="issue-actions">{issue.status === "Open" ? <><button className="button button--secondary button--small" disabled={busy} onClick={() => onDraftRequest(issue)}>Draft request</button><button className="button button--text button--small" disabled={busy} onClick={() => onResolve(issue)}><Check size={15} /> Resolve</button></> : <span className="status-pill status-pill--green"><CheckCircle2 size={13} /> Resolved</span>}</div>
      </article>)}
      {!issues.length && <div className="panel"><EmptyState title={filter === "Open" ? "No open issues" : "No resolved issues"} text="Run a quality check after the next data sync to refresh this inbox." /></div>}
    </div>
  </>;
}

function ApprovalsView({
  messages, busy, onApprove, onReject, onSendMock
}: {
  messages: Message[];
  busy: boolean;
  onApprove: (message: Message) => void;
  onReject: (message: Message) => void;
  onSendMock: (message: Message) => void;
}) {
  return <>
    <PageHeading eyebrow="Human review required" title="Approval queue" description="Nothing leaves your organization without a person reviewing it first." />
    <div className="approval-notice"><LockKeyhole size={17} /><span>Approval records the decision. “Simulate send” only tests the workflow; no email is delivered.</span></div>
    <div className="approval-list">
      {messages.map((message) => <article className="approval-card" key={message._id}>
        <div className="approval-top"><div className="approval-icon"><Send size={17} /></div><div><span className="eyebrow">{message.purpose}</span><h2>{message.subject}</h2></div><span className={`status-pill status-pill--${message.status === "Approved" ? "green" : "orange"}`}>{message.status === "Approved" ? "Approved · not sent" : "Needs approval"}</span></div>
        <div className="approval-recipient"><span>To</span><strong>{message.office} focal point</strong><span className="recipient-private">Contact details not connected</span></div>
        <div className="message-preview"><p>{message.body}</p></div>
        <div className="approval-foot"><span><ShieldCheck size={15} /> No beneficiary personal data included</span><div>{message.status === "Proposed" ? <><button className="button button--secondary button--small" disabled={busy} onClick={() => onReject(message)}><XCircle size={15} /> Reject</button><button className="button button--primary button--small" disabled={busy} onClick={() => onApprove(message)}><Check size={15} /> Approve draft</button></> : <><span className="approved-notice"><LockKeyhole size={14} /> Mock only · no email delivery</span><button className="button button--secondary button--small" disabled={busy} onClick={() => onSendMock(message)}>Simulate send</button></>}</div></div>
      </article>)}
      {!messages.length && <div className="panel"><EmptyState title="Queue is clear" text="New agent drafts will wait here for your decision." /></div>}
    </div>
  </>;
}

function GrantsView({
  grants, selected, indicators, busy, onSelect, onRecompute
}: {
  grants: Grant[];
  selected: Grant | null;
  indicators: Indicator[];
  busy: boolean;
  onSelect: (grant: Grant) => void;
  onRecompute: (grant: Grant) => void;
}) {
  const grant = selected || grants[0];
  return <>
    <PageHeading eyebrow="Programme portfolio" title="Grants & indicators" description="Track verified actuals against targets, with source records available for review." action={grant && <button className="button button--secondary" disabled={busy} onClick={() => onRecompute(grant)}><Activity size={15} /> Recompute actuals</button>} />
    <div className="grant-layout">
      <section className="panel grant-selector">
        <div className="panel-heading"><div><h2>Your grants</h2><p>{grants.length} active grants</p></div></div>
        {grants.map((item) => <button className={`grant-select-row ${grant?._id === item._id ? "grant-select-row--active" : ""}`} key={item._id} onClick={() => onSelect(item)}><span className="funder-mark funder-mark--blue"><Landmark size={17} /></span><span><strong>{item.title}</strong><small>{item.funder}</small></span><ArrowRight size={15} /></button>)}
      </section>
      {grant && <section className="panel grant-detail">
        <div className="grant-detail-head"><div><div className="eyebrow">{grant.funder} <span>·</span> {grant.profile}</div><h2>{grant.title}</h2><p>{grant.projectName} <span>·</span> {grant.region}</p></div><span className={`status-pill status-pill--${grant.status === "At risk" ? "orange" : "green"}`}>{grant.status}</span></div>
        <div className="grant-facts"><div><span>Reporting period</span><strong>{grant.period}</strong></div><div><span>Due date</span><strong>{dateLabel(grant.dueDate)}</strong></div><div><span>Readiness</span><strong>{grant.readiness}%</strong></div></div>
        <div className="indicator-heading"><div><h3>Results framework</h3><span>Actuals are computed from validated submissions.</span></div><span className="indicator-source"><ShieldCheck size={14} /> Deterministic calculations</span></div>
        <div className="indicator-list">
          {indicators.map((indicator) => {
            const achieved = percent(indicator.actual, indicator.target);
            return <article className="indicator-row" key={indicator._id}>
              <div className="indicator-title"><strong>{indicator.name}</strong><span>{indicator.code} <i>·</i> {indicator.validatedSubmissionCount} source records</span></div>
              <div className="indicator-meter"><div className="progress-track"><span style={{ width: `${achieved}%` }} /></div><span>{achieved}%</span></div>
              <div className="indicator-values"><strong>{indicator.actual.toLocaleString()} <small>{indicator.unit}</small></strong><span>of {indicator.target.toLocaleString()} target</span></div>
              <details className="indicator-evidence"><summary>Evidence</summary><div className="evidence-content">
                <div className="evidence-group"><strong>Calculation</strong><span>{indicator.formula}</span></div>
                <div className="evidence-group"><strong>By office</strong>{Object.entries(indicator.disaggregations?.byOffice || {}).map(([office, amount]) => <span key={office}>{office}<b>{amount}</b></span>)}</div>
                <div className="evidence-group"><strong>By age band</strong>{Object.entries(indicator.disaggregations?.byAgeBand || {}).map(([age, amount]) => <span key={age}>{age}<b>{amount}</b></span>)}</div>
                <div className="evidence-group"><strong>Validated source IDs ({indicator.sourceSubmissionIds.length})</strong><code>{indicator.sourceSubmissionIds.join(", ")}</code></div>
                <p>Beneficiary names are not used in calculations.</p>
              </div></details>
            </article>;
          })}
          {!indicators.length && <EmptyState title="No indicators configured" text="Add indicator definitions to this grant to begin tracking targets." />}
        </div>
      </section>}
    </div>
  </>;
}

function ActivityView({ activity }: { activity: AuditEntry[] }) {
  const labels: Record<string, string> = {
    demo_data_seeded: "Synthetic demo workspace created",
    report_drafted: "Report draft created",
    report_approved: "Report approved by a person",
    report_section_edited: "Report section edited",
    message_approved: "Field-office draft approved",
    message_rejected: "Field-office draft rejected",
    message_mock_sent: "Mock email send tested (not delivered)",
    report_mock_sent: "Mock report send tested (not delivered)",
    demo_integration_tested: "Mock integration test completed",
    issue_resolved: "Data-quality issue resolved",
    indicators_recomputed: "Indicator totals recomputed",
    quality_checks_run: "Data-quality checks completed",
    csv_submissions_imported: "CSV submissions imported",
    daily_tick_completed: "Scheduled processing completed",
    automation_run_completed: "Automation run completed",
    kobo_submissions_received: "Kobo submissions received"
  };
  return <>
    <PageHeading eyebrow="Traceability" title="Activity log" description="A record of automated checks and decisions made in this workspace." />
    <section className="panel audit-panel">
      <div className="panel-heading"><div><h2>Recent activity</h2><p>Actions are recorded with an actor and timestamp.</p></div><span className="audit-retention"><LockKeyhole size={14} /> Audit trail</span></div>
      <div className="audit-list">
        {activity.map((entry) => <article className="audit-row" key={entry._id}>
          <div className={`audit-icon audit-icon--${entry.actor.toLowerCase()}`} aria-hidden="true">{entry.actor === "Agent" ? "A" : entry.actor === "System" ? "S" : "U"}</div>
          <div className="audit-copy"><strong>{labels[entry.action] || shortAction(entry.action)}</strong><span>{entry.actor} <i>·</i> {entry.entityType || "Workspace"}</span></div>
          <time dateTime={entry.createdAt}>{new Intl.DateTimeFormat("en", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(entry.createdAt))}</time>
        </article>)}
        {!activity.length && <EmptyState title="No activity recorded" text="The audit trail will fill as the workspace is used." />}
      </div>
    </section>
  </>;
}

function IntegrationsView({
  grants, activeGrant, integrationStatuses, busy, onUpload, onTest
}: {
  grants: Grant[];
  activeGrant: Grant | null;
  integrationStatuses: IntegrationStatus[];
  busy: boolean;
  onUpload: (event: ChangeEvent<HTMLInputElement>) => void;
  onTest: (provider: string, simulated: boolean) => void;
}) {
  const integrations = [
    { id: "kobo", name: "KoboToolbox", detail: "Survey forms and incoming submissions", accent: "kob" },
    { id: "google-sheets", name: "Google Sheets", detail: "Logframe targets and computed actuals", accent: "sheets" },
    { id: "gmail", name: "Gmail", detail: "Approved field-office and donor messages", accent: "gmail" },
    { id: "google-calendar", name: "Google Calendar", detail: "Report due dates and review checkpoints", accent: "calendar" },
    { id: "gemini", name: "Gemini", detail: "Narrative drafts from aggregate figures only", accent: "gemini" }
  ];
  return <>
    <PageHeading eyebrow="Provider connections" title="Integrations" description="Check Kobo account access and review the other provider demos." />
    <div className="integration-layout">
      <section className="panel integration-panel">
        <div className="panel-heading"><div><h2>Provider checks</h2><p>The Kobo check is read-only. Other provider tests are simulated.</p></div></div>
        <div className="integration-list">
          {integrations.map(({ id, name, detail, accent }) => {
            const providerStatus = integrationStatuses.find((item) => item.id === id);
            const canTest = providerStatus?.simulated || (id === "kobo" && providerStatus?.status === "API token configured");
            return <article className="integration-row" key={id}>
            <div className={`integration-icon integration-icon--${accent}`} aria-hidden="true">{id === "google-sheets" ? "GS" : id === "google-calendar" ? "GC" : id === "gemini" ? "G" : id === "gmail" ? "M" : "K"}</div><div className="integration-copy"><strong>{name}</strong><span>{detail}</span></div><span className="integration-state"><i />{providerStatus?.status || "Status unavailable"}</span><button className="button button--secondary button--small" disabled={busy || !canTest} onClick={() => onTest(id, Boolean(providerStatus?.simulated))}>{id === "kobo" && !providerStatus?.simulated ? "Test API connection" : id === "gemini" ? "Check mode" : "Run mock test"}</button>
            </article>;
          })}
        </div>
      </section>
      <section className="panel upload-panel">
        <div className="upload-illustration"><Upload size={23} /></div><h2>Import survey data</h2><p>Upload an approved CSV export when a Kobo connection is unavailable. Personal-data columns are rejected.</p>
        <div className="csv-format"><strong>Required columns</strong><code>sourceId, indicatorCode, office, submittedAt, value</code><span>Optional: ageBand, sex, location, durationSeconds, outsideProjectArea</span></div>
        <label className={`button button--primary upload-label ${busy ? "button--disabled" : ""}`}><Upload size={15} /> Upload CSV<input type="file" accept=".csv,text/csv" disabled={busy || !grants.length} onChange={onUpload} /></label>
        <div className="privacy-note"><LockKeyhole size={14} /> No raw file is retained after parsing.</div>
        {!grants.length && <small className="upload-warning">Seed a grant before importing data.</small>}
        {activeGrant && <span className="upload-grant">Import target: {activeGrant.title}</span>}
      </section>
    </div>
    <div className="integration-security"><ShieldCheck size={18} /><div><strong>Read-only Kobo check</strong><p>The Kobo test verifies account access without retrieving submissions. Other provider tests remain simulated. Gmail simulation does not deliver email; Gemini report drafting may use quota when its API key is configured.</p></div></div>
  </>;
}

function ReportReview({
  report, busy, mockMode, onSaveSection, onApprove, onSendMock, onExport
}: {
  report: Report;
  busy: boolean;
  mockMode: boolean;
  onSaveSection: (sectionId: string, text: string) => Promise<void>;
  onApprove: () => void;
  onSendMock: () => void;
  onExport: (format: "docx" | "pdf") => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [draftText, setDraftText] = useState("");
  const canEdit = report.status === "Draft" || report.status === "In review";
  const startEditing = (section: ReportSection) => {
    setEditing(section.sectionId);
    setDraftText(section.text);
  };
  return <>
    <PageHeading eyebrow={`${report.period} · ${report.generatedWith}`} title={report.title} description="Review each section against its source data before approving the report." action={<div className="report-actions"><button className="button button--secondary" onClick={() => onExport("docx")}><ArrowDownToLine size={15} /> DOCX</button><button className="button button--secondary" onClick={() => onExport("pdf")}><ArrowDownToLine size={15} /> PDF</button></div>} />
    <div className="report-review-layout">
      <div className="report-editor">
        <div className="report-status-banner"><div className={`status-check ${report.grounding.passed ? "status-check--pass" : "status-check--warn"}`}>{report.grounding.passed ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}</div><div><strong>{report.grounding.passed ? "Numbers match verified data" : "Review unverified numbers"}</strong><span>{report.grounding.passed ? "Every figure is checked against computed indicator values." : `Unverified: ${report.grounding.unverified.join(", ")}`}</span></div><span className={`status-pill status-pill--${report.status === "Approved" ? "green" : "blue"}`}>{report.status}</span></div>
        {report.sections.map((section) => <article className="report-section-card" key={section.sectionId}>
          <div className="report-section-head"><div><span className="eyebrow">{section.status === "Ready" ? "Grounded section" : "Review required"}</span><h2>{section.title}</h2></div>{canEdit && editing !== section.sectionId && <button className="button button--secondary button--small" onClick={() => startEditing(section)}>Edit section</button>}</div>
          {editing === section.sectionId ? <div className="section-editor"><label htmlFor={`section-${section.sectionId}`}>Section text</label><textarea id={`section-${section.sectionId}`} value={draftText} onChange={(event) => setDraftText(event.target.value)} rows={8} /><div><button className="button button--secondary button--small" onClick={() => setEditing(null)}>Cancel</button><button className="button button--primary button--small" disabled={busy} onClick={async () => { await onSaveSection(section.sectionId, draftText); setEditing(null); }}>Save and check figures</button></div></div> : <p className="report-section-text">{section.text}</p>}
          {section.evidence && section.evidence.length > 0 && <details className="report-evidence-details">
            <summary><ShieldCheck size={14} /> View calculations and source records</summary>
            <div className="report-evidence-list">
              {section.evidence.map((item) => <div className="report-evidence-item" key={item.indicatorCode}>
                <strong>{item.indicatorName}</strong>
                <span>{item.actual.toLocaleString()} {item.unit} of {item.target.toLocaleString()} target</span>
                <small>Formula: {item.formula}</small>
                <code>{item.sourceSubmissionIds.join(", ")}</code>
              </div>)}
            </div>
          </details>}
        </article>)}
        {canEdit && <div className="report-approve-row"><div><strong>Ready to approve?</strong><span>Approval is recorded. Email delivery is not enabled in this demo.</span></div><button className="button button--primary" disabled={busy || !report.grounding.passed || report.compliance.some((item) => !item.passed)} onClick={onApprove}><CheckCheck size={16} /> Approve report</button></div>}
        {report.status === "Approved" && mockMode && <div className="report-approve-row"><div><strong>Mock delivery only</strong><span>This records a simulated send status. No email will be delivered.</span></div><button className="button button--secondary" disabled={busy} onClick={onSendMock}>Simulate send</button></div>}
      </div>
      <aside className="report-evidence">
        <section className="panel evidence-panel"><div className="panel-heading"><div><h2>Compliance</h2><p>Funder profile checks</p></div><FileCheck2 size={18} className="panel-heading-icon" /></div>
          <div className="compliance-list">{report.compliance.map((item) => <div className="compliance-row" key={item.label}><span className={`compliance-check ${item.passed ? "compliance-check--pass" : "compliance-check--todo"}`}>{item.passed ? <Check size={13} /> : <Clock3 size={13} />}</span><div><strong>{item.label}</strong><span>{item.detail}</span></div></div>)}</div>
        </section>
        <section className="panel evidence-panel"><div className="panel-heading"><div><h2>Grounding check</h2><p>Deterministic number verification</p></div><ShieldCheck size={18} className="panel-heading-icon" /></div>
          <div className={`grounding-card ${report.grounding.passed ? "grounding-card--pass" : "grounding-card--warn"}`}><div>{report.grounding.passed ? <CheckCircle2 size={17} /> : <AlertCircle size={17} />}<strong>{report.grounding.passed ? "All figures verified" : "Numbers need review"}</strong></div><p>{report.grounding.passed ? "Every number in report text appears in the verified report data." : `Check these values: ${report.grounding.unverified.join(", ")}`}</p></div>
          <div className="privacy-evidence"><LockKeyhole size={15} /><span>Beneficiary personal data is excluded from AI prompts and report evidence.</span></div>
        </section>
      </aside>
    </div>
  </>;
}

function EmptyState({ title, text }: { title: string; text: string }) {
  return <div className="empty-state"><div><Inbox size={19} /></div><strong>{title}</strong><span>{text}</span></div>;
}
