"use client";

// @ts-nocheck
import React, { useState, useEffect, useCallback } from "react";
import ClientIntakeForm from "./IntakeForm";
import StaffForms from "./StaffForms";
import {
  Home, LogIn, LogOut, Calendar, Check, X, FileText, Bell,
  ClipboardList, Users, Settings, Send, AlertCircle, ChevronLeft,
  Clock, ShieldCheck, TrendingUp, PenLine, Moon, ArrowRight, Wrench
} from "lucide-react";

declare global {
  interface Window { google?: any; }
}

const STORAGE_KEY = "ashrei-impact-resident-care";
const GOOGLE_CLIENT_ID = "763224714860-t1srggj7a6jp14iceh40c1c0g6gcf87h.apps.googleusercontent.com";
const GOOGLE_SHEET_ID = "13yiU4efcTMpriA10i4_xS50gIlAN4tbAi6BaF9StKH0";
const GOOGLE_OWNER_EMAIL = "ashreiimpactfoundation@gmail.com";
const GOOGLE_SIGN_IN_SCOPE = "openid email";
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const DEFAULT_CURFEWS = { 0: "22:00", 1: "22:00", 2: "22:00", 3: "22:00", 4: "22:00", 5: "23:00", 6: "23:00" };

const theme = {
  bg: "#F7F5EF",
  card: "#FFFFFF",
  ink: "#22332D",
  inkSoft: "#66736E",
  border: "#DDD9CC",
  primary: "#174C3C",
  primarySoft: "#E2EEE9",
  accent: "#C49342",
  accentSoft: "#F5EEDC",
  amber: "#B9812E",
  amberSoft: "#FAF0DE",
  red: "#AD5A47",
  redSoft: "#F7E8E3",
};

function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

function defaultData() {
  const now = Date.now();
  return {
    tenants: [], checkins: [], requests: [],
    maintenance: [], dailyReports: [], incidentReports: [], staffForms: [], uaTests: [], payments: [], monthlyCharges: [], ownerWriteUps: [],
    settings: { curfews: { ...DEFAULT_CURFEWS }, managerName: "Program coordinator", managerPhone: "" },
    auditLog: [],
    notifications: [],
  };
}

function loadGoogleIdentity() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-google-identity]');
    if (existing) {
      existing.addEventListener("load", resolve, { once: true });
      existing.addEventListener("error", () => reject(new Error("Google sign-in could not load.")), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.dataset.googleIdentity = "true";
    script.onload = resolve;
    script.onerror = () => reject(new Error("Google sign-in could not load."));
    document.head.appendChild(script);
  });
}

function requestGoogleToken() {
  return new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: GOOGLE_SIGN_IN_SCOPE,
      callback: response => response.error ? reject(new Error(response.error)) : resolve(response.access_token),
      error_callback: () => reject(new Error("Google sign-in was cancelled or blocked.")),
    });
    client.requestAccessToken({ prompt: "select_account" });
  });
}

function iso(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

function sheetRows(data) {
  return {
    Residents: data.tenants.map(t => [t.id, t.name, t.phone || "", t.email || "", t.room || "", t.bed || "", iso(t.admissionDate), Boolean(t.active), iso(t.signedAt), Boolean(t.consentDrugTest), Boolean(t.occupancyTermsAccepted), t.administrativeFee ?? 100, Boolean(t.paymentsNonRefundable), t.approvalStatus || (t.active ? "approved" : "pending"), iso(t.submittedAt), t.reviewedBy || "", iso(t.reviewedAt)]),
    "Check-Ins": data.checkins.map(c => { const d = new Date(c.timestamp); return [c.id, c.tenantId, data.tenants.find(t => t.id === c.tenantId)?.name || "", c.type, d.toISOString().slice(0, 10), d.toLocaleTimeString(), c.onTime ? "On time" : "Late", c.notes || ""]; }),
    "Overnight Requests": data.requests.map(r => [r.id, r.tenantId, data.tenants.find(t => t.id === r.tenantId)?.name || "", r.destination || "", r.requestedDate || "", r.returnDate || "", r.reason || "", r.status, r.decidedBy || "", iso(r.decidedAt), r.address || "", r.hostName || "", r.hostRelationship || ""]),
    "Program Settings": [["Coordinator Name", data.settings.managerName || ""], ["Coordinator Phone", data.settings.managerPhone || ""], ...DAY_NAMES.map((day, index) => [`Curfew ${day}`, data.settings.curfews[index] || ""])],
    "Audit Log": data.auditLog.map(a => [a.id, iso(a.timestamp), a.actor || "", a.action || "", a.entityType || "", a.entityId || "", a.detail || ""]),
    Notifications: data.notifications.map(n => [n.id, n.to || "", n.channel || "", n.message || "", "queued", iso(n.timestamp), ""]),
  };
}

async function googleRequest(path, token, options = {}) {
  const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${GOOGLE_SHEET_ID}${path}`, {
    ...options,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(options.headers || {}) },
  });
  if (!response.ok) throw new Error(`Google Sheets returned ${response.status}.`);
  return response.json();
}

async function loadGoogleData(token) {
  const response = await fetch("/api/portal", { headers: { Authorization: `Bearer ${token}` } });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Owner data could not be loaded.");
  return result.data;
}

async function saveGoogleData(data, token) {
  const response = await fetch("/api/portal", { method: "PUT", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ data }) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Owner data could not be saved.");
  return result.data;
}

function daysBetween(a, b) {
  return Math.floor((b - a) / 86400000);
}

function fmtTime(ts) {
  return new Date(ts).toLocaleString(undefined, {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  });
}

function fmtDate(ts) {
  return new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export default function App() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [role, setRole] = useState(null); // 'resident' | 'manager' | 'owner' | 'intake'
  const [residentId, setResidentId] = useState(null);
  const [googleAccessToken, setGoogleAccessToken] = useState(null);
  const [googleUser, setGoogleUser] = useState(null);
  const [syncStatus, setSyncStatus] = useState("Not connected");

  useEffect(() => {
    (async () => {
      try {
        // New application and staff records are loaded only after owner verification.
        // Keep any preexisting local records untouched for the owner to reconcile separately.
        setData(defaultData());
      } catch (e) {
        setError("Could not load saved data. You can still use the app, but changes may not persist.");
        setData(defaultData());
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("owner") === "1") setRole("ownerMenu");
    if (params.get("manager") === "1") setRole("houseManager");
  }, []);

  const persist = useCallback(async (next) => {
    setData(next);
    try {
      if (!googleAccessToken) return false;
      setSyncStatus("Saving securely…");
      await saveGoogleData(next, googleAccessToken);
      setSyncStatus("Saved to Google Sheets");
      return true;
    } catch {
      setSyncStatus("Secure connection needs attention");
      setError("Changes could not be saved to the private system. Reconnect as Owner and try again.");
      return false;
    }
  }, [googleAccessToken]);

  const connectGoogle = useCallback(async () => {
    setError(null);
    setSyncStatus("Connecting to Google…");
    try {
      await loadGoogleIdentity();
      const token = await requestGoogleToken();
      const profileResponse = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: `Bearer ${token}` } });
      if (!profileResponse.ok) throw new Error("Google could not verify this account.");
      const profile = await profileResponse.json();
      if ((profile.email || "").toLowerCase() !== GOOGLE_OWNER_EMAIL) {
        window.google.accounts.oauth2.revoke(token);
        throw new Error(`Access is restricted to ${GOOGLE_OWNER_EMAIL}.`);
      }
      const saved = await loadGoogleData(token);
      if (saved) {
        setData(saved);
      } else {
        const legacy = window.localStorage.getItem(STORAGE_KEY);
        const initial = legacy ? JSON.parse(legacy) : data;
        await saveGoogleData(initial, token);
        setData(initial);
      }
      setGoogleAccessToken(token);
      setGoogleUser(profile.email);
      setSyncStatus("Owner connection verified");
    } catch (e) {
      setGoogleAccessToken(null);
      setGoogleUser(null);
      setSyncStatus("Not connected");
      setError(e?.message || "Google Sheets could not be connected.");
    }
  }, [data]);

  const addAudit = (draft, actor, action, detail) => {
    draft.auditLog = [
      { id: uid(), timestamp: Date.now(), actor, action, detail },
      ...draft.auditLog,
    ].slice(0, 2000);
  };

  const addNotification = (draft, to, channel, message) => {
    draft.notifications = [
      { id: uid(), timestamp: Date.now(), to, channel, message },
      ...draft.notifications,
    ].slice(0, 2000);
  };

  if (loading || !data) {
    return (
      <div style={{ background: theme.bg, minHeight: 400, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "system-ui" }}>
        <div style={{ color: theme.inkSoft }}>Loading participant care workspace…</div>
      </div>
    );
  }

  return (
    <div style={{ background: theme.bg, minHeight: "100vh", fontFamily: "'Source Sans Pro', system-ui, sans-serif", color: theme.ink, padding: "1.5rem 0" }}>
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600&family=Source+Sans+3:wght@400;500;600&display=swap" rel="stylesheet" />
      <div style={{ maxWidth: 880, margin: "0 auto", padding: "0 1.25rem" }}>
        <Header role={role} setRole={setRole} setResidentId={setResidentId} />
        {error && (
          <div style={{ background: theme.redSoft, color: theme.red, padding: "0.6rem 0.9rem", borderRadius: 8, fontSize: 13, marginBottom: 12 }}>
            {error}
          </div>
        )}
        {!role && <Landing setRole={setRole} setResidentId={setResidentId} data={data} />}
        {role === "intake" && (
          <ClientIntakeForm onDone={() => setRole(null)} />
        )}
        {role === "resident" && (
          <ResidentView
            data={data}
            persist={persist}
            addAudit={addAudit}
            addNotification={addNotification}
            residentId={residentId}
            setResidentId={setResidentId}
          />
        )}
        {role === "houseManager" && <HouseManagerPortal />}
        {role === "houseManagerOwner" && !googleAccessToken && <GoogleSheetAccess onConnect={connectGoogle} status={syncStatus} />}
        {role === "houseManagerOwner" && googleAccessToken && <HouseManagerPortal ownerToken={googleAccessToken} />}
        {role === "ownerMenu" && !googleAccessToken && (
          <GoogleSheetAccess onConnect={connectGoogle} status={syncStatus} />
        )}
        {role === "ownerMenu" && googleAccessToken && <OwnerMenu setRole={setRole} />}
        {(role === "manager" || role === "owner") && !googleAccessToken && (
          <GoogleSheetAccess onConnect={connectGoogle} status={syncStatus} />
        )}
        {(role === "manager" || role === "owner") && googleAccessToken && (
          <ManagerView
            data={data}
            persist={persist}
            addAudit={addAudit}
            addNotification={addNotification}
            readOnly={role === "owner"}
            googleUser={googleUser}
            syncStatus={syncStatus}
            ownerToken={googleAccessToken}
          />
        )}
      </div>
    </div>
  );
}

function GoogleSheetAccess({ onConnect, status }) {
  return (
    <Panel title="Owner verification required" subtitle="Participant records and approval tools are restricted to the authorized Ashrei Impact Foundation Google account.">
      <div style={{ background: theme.primarySoft, borderRadius: 10, padding: "0.9rem 1rem", marginBottom: 14, fontSize: 13, lineHeight: 1.6 }}>
        Sign in as <strong>{GOOGLE_OWNER_EMAIL}</strong> to open the management workspace and synchronize changes with the private Google Sheet.
      </div>
      <button onClick={onConnect} style={btnPrimary}><ShieldCheck size={16} /> Connect Google Sheet</button>
      <div style={{ marginTop: 10, fontSize: 12, color: theme.inkSoft }}>{status}</div>
    </Panel>
  );
}

function OwnerMenu({ setRole }) {
  return (
    <div>
      <p style={{ color: theme.inkSoft, fontSize: 15, marginBottom: 22, maxWidth: 480 }}>
        Owner management workspace. Choose the view you need.
      </p>
      <div className="role-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
        <RoleCard icon={<ClipboardList size={20} />} title="Program team" desc="Review requests, monitor check-ins, run reports" onClick={() => setRole("manager")} />
        <RoleCard icon={<TrendingUp size={20} />} title="Foundation leadership" desc="View charts and program reports" onClick={() => setRole("owner")} />
        <RoleCard icon={<FileText size={20} />} title="Staff forms and reports" desc="Open the three staff tools with your verified owner email" onClick={() => setRole("houseManagerOwner")} />
      </div>
    </div>
  );
}

function Header({ role, setRole, setResidentId }) {
  return (
    <div className="portal-header" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 24, paddingTop: 4, gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, cursor: role ? "pointer" : "default" }}
           onClick={() => { if (role) { setRole(null); setResidentId(null); } }}>
        <img src="/ashrei-impact-logo.svg" alt="Ashrei Impact Foundation" style={{ width: 52, height: 52, objectFit: "contain", borderRadius: 8 }} />
        <div>
          <div style={{ fontFamily: "'Fraunces', serif", fontWeight: 600, fontSize: 19 }}>Ashrei Impact Foundation</div>
          <div style={{ fontSize: 10, color: theme.inkSoft, letterSpacing: "0.08em", textTransform: "uppercase" }}>Participant care portal</div>
          <div className="portal-contact" onClick={event => event.stopPropagation()}><span><strong>Email:</strong> <a href="mailto:ashreiimpactfoundation@gmail.com">ashreiimpactfoundation@gmail.com</a></span><span><strong>Contact number:</strong> <a href="tel:+17373444075">737-344-4075</a></span></div>
        </div>
      </div>
      {role && (
        <button onClick={() => { setRole(null); setResidentId(null); }}
          style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: theme.inkSoft, background: "none", border: "none", cursor: "pointer" }}>
          <ChevronLeft size={15} /> Switch view
        </button>
      )}
    </div>
  );
}

function Landing({ setRole, setResidentId, data }) {
  const activeCount = data.tenants.filter(t => t.active).length;
  return (
    <div>
      <p style={{ color: theme.inkSoft, fontSize: 15, marginBottom: 22, maxWidth: 480 }}>
        Select the option that applies to you.
        {activeCount > 0 && ` ${activeCount} active participant${activeCount === 1 ? "" : "s"}.`}
      </p>
      <div className="welcome-grid">
        <img
          className="welcome-art"
          src="/bird-pepper-place-art.jpg"
          alt="Bird Pepper Place artwork with a dove and the Austin skyline"
          width={884}
          height={884}
        />
        <div className="welcome-options">
          <RoleCard icon={<PenLine size={20} />} title="Ashrei New Participant Intake" desc="Complete your occupancy agreement and program commitments" onClick={() => setRole("intake")} accent />
          <RoleCard icon={<LogIn size={20} />} title="I am a participant at Ashrei currently" desc="Submit ongoing requests to the program team" onClick={() => setRole("resident")} />
        </div>
      </div>
      <button onClick={() => setRole("houseManager")} style={{ border: 0, background: "none", color: theme.primary, cursor: "pointer", marginTop: 18, padding: 0, fontSize: 13 }}>Authorized staff forms and reports</button>
    </div>
  );
}

function RoleCard({ icon, title, desc, onClick, accent }) {
  return (
    <button onClick={onClick} style={{
      textAlign: "left", background: theme.card, border: `1px solid ${theme.border}`,
      borderRadius: 12, padding: "1.1rem 1.2rem", cursor: "pointer", display: "flex", gap: 12,
    }}>
      <div style={{ color: accent ? theme.accent : theme.primary, marginTop: 2 }}>{icon}</div>
      <div>
        <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 3 }}>{title}</div>
        <div style={{ fontSize: 13, color: theme.inkSoft, lineHeight: 1.4 }}>{desc}</div>
      </div>
    </button>
  );
}

/* ---------------- INTAKE / LEASE SIGNING ---------------- */

/* ---------------- RESIDENT VIEW ---------------- */

function ResidentView({ data, persist, addAudit, addNotification, residentId, setResidentId }) {
  const active = data.tenants.filter(t => t.active);
  const tenant = data.tenants.find(t => t.id === residentId);

  if (!tenant) {
    return (
      <ResidentOvernightRequest />
    );
  }

  const myCheckins = data.checkins.filter(c => c.tenantId === tenant.id).sort((a, b) => b.timestamp - a.timestamp);
  const lastEvent = myCheckins[0];
  const isCheckedIn = lastEvent?.type === "in";
  const daysIn = daysBetween(tenant.admissionDate, Date.now());
  const eligibleForOvernight = daysIn > 10 && tenant.consentDrugTest;

  const doCheck = async (type) => {
    const next = JSON.parse(JSON.stringify(data));
    const now = Date.now();
    const dow = new Date(now).getDay();
    const curfew = next.settings.curfews[dow] || "21:00";
    const [ch, cm] = curfew.split(":").map(Number);
    const curfewTs = new Date(now).setHours(ch, cm, 0, 0);
    const onTime = type === "out" ? true : now <= curfewTs;

    next.checkins.unshift({ id: uid(), tenantId: tenant.id, type, timestamp: now, onTime });
    addAudit(next, tenant.name, `check_${type}`, onTime ? "On time" : "Late arrival");

    if (type === "in" && !onTime) {
    const mgrPhone = next.settings.managerPhone || "program coordinator";
      addNotification(next, mgrPhone, "sms",
        `Late arrival: ${tenant.name} checked in at ${fmtTime(now)} — curfew was ${curfew}. (Simulated: connect Twilio to actually send this text.)`);
    }
    await persist(next);
  };

  return (
    <div>
      <Panel title={`Hi, ${tenant.name.split(" ")[0]}`} subtitle={`Day ${daysIn} in the program${tenant.room && tenant.bed ? ` · Room ${tenant.room}, Bed ${tenant.bed}` : " · Assignment pending"}`}>
        <div style={{ display: "flex", gap: 10, marginBottom: 4 }}>
          <button onClick={() => doCheck("in")} disabled={isCheckedIn} style={isCheckedIn ? btnDisabled : btnPrimary}>
            <LogIn size={15} style={{ marginRight: 6, verticalAlign: -2 }} /> Check in
          </button>
          <button onClick={() => doCheck("out")} disabled={!isCheckedIn} style={!isCheckedIn ? btnDisabled : btnSecondary}>
            <LogOut size={15} style={{ marginRight: 6, verticalAlign: -2 }} /> Check out
          </button>
        </div>
        <p style={{ fontSize: 12.5, color: theme.inkSoft, marginTop: 10 }}>
          Currently {isCheckedIn ? "checked in" : "checked out"}
          {lastEvent ? ` · last activity ${fmtTime(lastEvent.timestamp)}` : ""}.
          Today's curfew: {data.settings.curfews[new Date().getDay()]}.
        </p>
      </Panel>

      <Panel title="Recent check-ins">
        {myCheckins.length === 0 ? <EmptyState text="No check-ins recorded yet." /> : (
          <div style={{ display: "grid", gap: 6 }}>
            {myCheckins.slice(0, 8).map(c => (
              <div key={c.id} style={listRow}>
                <span>{c.type === "in" ? "Checked in" : "Checked out"} — {fmtTime(c.timestamp)}</span>
                {c.type === "in" && (
                  <Badge tone={c.onTime ? "accent" : "amber"}>{c.onTime ? "On time" : "Late"}</Badge>
                )}
              </div>
            ))}
          </div>
        )}
      </Panel>

      <OvernightPanel
        tenant={tenant} data={data} persist={persist} addAudit={addAudit}
        eligibleForOvernight={eligibleForOvernight} daysIn={daysIn}
      />
    </div>
  );
}

function OvernightPanel({ tenant, data, persist, addAudit, eligibleForOvernight, daysIn }) {
  const [date, setDate] = useState("");
  const [returnDate, setReturnDate] = useState("");
  const [stay, setStay] = useState({ destination: "", address: "", hostName: "", hostRelationship: "", reason: "" });
  const [consentThisTrip, setConsentThisTrip] = useState(false);
  const myRequests = data.requests.filter(r => r.tenantId === tenant.id).sort((a, b) => b.createdAt - a.createdAt);

  const blockers = [];
  if (daysIn <= 10) blockers.push(`You need more than 10 days in the program (currently day ${daysIn}).`);
  if (!tenant.consentDrugTest) blockers.push("Your intake record doesn't show drug-test consent on file — see the program coordinator.");

  const canSubmit = eligibleForOvernight && date && returnDate && returnDate >= date && Object.values(stay).every(value => value.trim()) && consentThisTrip;

  const submit = async () => {
    const next = JSON.parse(JSON.stringify(data));
    const req = {
      id: uid(), tenantId: tenant.id, requestedDate: date, returnDate,
      destination: stay.destination.trim(), address: stay.address.trim(), hostName: stay.hostName.trim(), hostRelationship: stay.hostRelationship.trim(), reason: stay.reason.trim(),
      status: "pending", createdAt: Date.now(), decidedAt: null, decidedBy: null,
      testRequired: true, testResult: null,
      eligibleAtRequest: true,
    };
    next.requests.unshift(req);
    addAudit(next, tenant.name, "overnight_requested", `Requested overnight ${date} to ${returnDate}.`);
    await persist(next);
    setDate(""); setReturnDate(""); setStay({ destination: "", address: "", hostName: "", hostRelationship: "", reason: "" }); setConsentThisTrip(false);
  };

  return (
    <Panel title="Overnight stay request" subtitle="Approved overnight stays require a drug test upon return.">
      {!eligibleForOvernight ? (
        <div style={{ background: theme.amberSoft, color: theme.amber, padding: "0.7rem 0.9rem", borderRadius: 8, fontSize: 13.5 }}>
          {blockers.map((b, i) => <div key={i}>{b}</div>)}
        </div>
      ) : (
        <>
          <div className="two-col-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <Field label="Leaving"><input type="date" value={date} onChange={e => setDate(e.target.value)} style={input} /></Field>
            <Field label="Returning"><input type="date" value={returnDate} onChange={e => setReturnDate(e.target.value)} style={input} /></Field>
          </div>
          <Field label="Stay location"><input required value={stay.destination} onChange={e => setStay({ ...stay, destination: e.target.value })} style={input} placeholder="City and place you will stay" /></Field>
          <Field label="Street address"><input required value={stay.address} onChange={e => setStay({ ...stay, address: e.target.value })} style={input} placeholder="Street, city, state and ZIP" /></Field>
          <div className="two-col-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <Field label="Person you are staying with"><input required value={stay.hostName} onChange={e => setStay({ ...stay, hostName: e.target.value })} style={input} /></Field>
            <Field label="Relationship to this person"><input required value={stay.hostRelationship} onChange={e => setStay({ ...stay, hostRelationship: e.target.value })} style={input} /></Field>
          </div>
          <Field label="Reason for overnight stay"><textarea required value={stay.reason} onChange={e => setStay({ ...stay, reason: e.target.value })} style={{ ...input, minHeight: 70, resize: "vertical" }} /></Field>
          <CheckField label="I consent to a drug test upon my return from this trip" checked={consentThisTrip} onChange={setConsentThisTrip} />
          <button disabled={!canSubmit} onClick={submit} style={{ ...(canSubmit ? btnPrimary : btnDisabled), marginTop: 6 }}>
            Submit request
          </button>
        </>
      )}

      {myRequests.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <div style={{ fontSize: 12.5, fontWeight: 600, color: theme.inkSoft, marginBottom: 8 }}>YOUR REQUESTS</div>
          <div style={{ display: "grid", gap: 6 }}>
            {myRequests.map(r => (
              <div key={r.id} style={listRow}>
                <span>{r.requestedDate} → {r.returnDate}{r.destination ? ` · ${r.destination}` : ""}</span>
                <Badge tone={r.status === "approved" ? "accent" : r.status === "denied" ? "red" : "amber"}>
                  {r.status}
                </Badge>
              </div>
            ))}
          </div>
        </div>
      )}
    </Panel>
  );
}

/* ---------------- MANAGER / OWNER VIEW ---------------- */

function ManagerView({ data, persist, addAudit, addNotification, readOnly, googleUser, syncStatus, ownerToken }) {
  const [tab, setTab] = useState(readOnly ? "reports" : "today");
  const tabs = readOnly
    ? [["reports", "Reports"], ["payments", "Participant payments"], ["uaTests", "UA test log"], ["writeUps", "Owner write-ups"]]
    : [["today", "Today"], ["intakes", "Intake approvals"], ["assignments", "Rooms & beds"], ["requests", "Overnight requests"], ["payments", "Participant payments"], ["uaTests", "UA test log"], ["writeUps", "Owner write-ups"], ["maintenance", "Maintenance"], ["houseReports", "House reports"], ["staffRecords", "Staff records"], ["reports", "Reports"], ["comms", "Notifications"], ["settings", "Settings"]];

  return (
    <div>
      <div style={{ background: theme.primarySoft, border: `1px solid ${theme.primary}22`, borderRadius: 10, padding: "0.7rem 0.85rem", marginBottom: 14, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", fontSize: 13 }}>
        <span><strong>Google Sheets connected</strong> · {googleUser}<br /><span style={{ color: theme.inkSoft }}>{syncStatus}</span></span>
        <a href={`https://docs.google.com/spreadsheets/d/${GOOGLE_SHEET_ID}/edit`} target="_blank" rel="noreferrer" style={{ color: theme.primary, fontWeight: 600 }}>Open private Sheet</a>
      </div>
      <div style={{ display: "flex", gap: 6, marginBottom: 18, flexWrap: "wrap" }}>
        {tabs.map(([key, label]) => (
          <button key={key} onClick={() => setTab(key)} style={tab === key ? tabActive : tabInactive}>{label}</button>
        ))}
      </div>
      {tab === "today" && <TodayTab data={data} />}
      {tab === "intakes" && <IntakeApprovalsTab data={data} persist={persist} addAudit={addAudit} addNotification={addNotification} ownerToken={ownerToken} />}
      {tab === "assignments" && <AssignmentsTab data={data} persist={persist} addAudit={addAudit} />}
      {tab === "requests" && <RequestsTab data={data} persist={persist} addAudit={addAudit} addNotification={addNotification} />}
      {tab === "payments" && <ParticipantPayments data={data} persist={persist} addAudit={addAudit} />}
      {tab === "uaTests" && <UATestLog data={data} persist={persist} addAudit={addAudit} />}
      {tab === "writeUps" && <OwnerWriteUps data={data} persist={persist} addAudit={addAudit} />}
      {tab === "maintenance" && <MaintenanceTab data={data} />}
      {tab === "houseReports" && <HouseReportsTab data={data} />}
      {tab === "staffRecords" && <StaffRecordsTab data={data} />}
      {tab === "reports" && <ReportsTab data={data} />}
      {tab === "comms" && <CommsTab data={data} persist={persist} addAudit={addAudit} addNotification={addNotification} />}
      {tab === "settings" && <SettingsTab data={data} persist={persist} addAudit={addAudit} />}
    </div>
  );
}

function OwnerWriteUps({ data, persist, addAudit }) {
  const [form, setForm] = useState({ participant: "", incidentDate: "", offense: "", consequence: "", notes: "" });
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const names = [...new Set((data.tenants || []).filter(t => t.active || t.approvalStatus === "approved").map(t => t.name?.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const records = [...(data.ownerWriteUps || [])].sort((a, b) => b.incidentDate.localeCompare(a.incidentDate) || b.createdAt - a.createdAt);
  const save = async event => {
    event.preventDefault();
    const participant = form.participant.trim(), offense = form.offense.trim(), consequence = form.consequence.trim();
    if (!participant || !/^\d{4}-\d{2}-\d{2}$/.test(form.incidentDate) || !offense || !consequence) { setStatus("Enter the participant, date, offense or violation, and consequence."); return; }
    setBusy(true); setStatus("");
    const next = JSON.parse(JSON.stringify(data));
    next.ownerWriteUps = next.ownerWriteUps || [];
    next.ownerWriteUps.unshift({ id: uid(), participant, participantId: next.tenants.find(t => t.name?.toLowerCase() === participant.toLowerCase())?.id || "", incidentDate: form.incidentDate, offense, consequence, notes: form.notes.trim(), recordedBy: GOOGLE_OWNER_EMAIL, createdAt: Date.now() });
    addAudit(next, GOOGLE_OWNER_EMAIL, "owner_write_up_recorded", `Owner write-up recorded for ${participant} on ${form.incidentDate}.`);
    const saved = await persist(next);
    setBusy(false);
    if (saved) { setForm({ participant: "", incidentDate: "", offense: "", consequence: "", notes: "" }); setStatus("Write-up saved to the private workbook."); }
    else setStatus("Write-up did not save. Reconnect as Owner and try again.");
  };
  return <div>
    <Panel title="Owner participant write-up" subtitle="Record the facts and the action you decided. Saving a report does not itself give notice, terminate occupancy, or restrict access to the residence.">
      <form onSubmit={save}>
        <Field label="Participant name"><input list="owner-write-up-participants" required maxLength={120} value={form.participant} onChange={e => setForm(current => ({ ...current, participant: e.target.value }))} style={input} placeholder="Select or enter participant name" /></Field>
        <datalist id="owner-write-up-participants">{names.map(name => <option key={name} value={name} />)}</datalist>
        <Field label="Date of offense or violation"><input required type="date" value={form.incidentDate} onChange={e => setForm(current => ({ ...current, incidentDate: e.target.value }))} style={input} /></Field>
        <Field label="Offense or violation"><textarea required maxLength={4000} value={form.offense} onChange={e => setForm(current => ({ ...current, offense: e.target.value }))} style={{ ...input, minHeight: 100, resize: "vertical" }} placeholder="Describe what happened, when, and the applicable rule" /></Field>
        <Field label="Consequence or corrective action"><textarea required maxLength={4000} value={form.consequence} onChange={e => setForm(current => ({ ...current, consequence: e.target.value }))} style={{ ...input, minHeight: 90, resize: "vertical" }} placeholder="Record the decision and any follow-up date" /></Field>
        <Field label="Additional notes"><textarea maxLength={4000} value={form.notes} onChange={e => setForm(current => ({ ...current, notes: e.target.value }))} style={{ ...input, minHeight: 76, resize: "vertical" }} placeholder="Conversation, witness, prior warning, or next step" /></Field>
        <button type="submit" disabled={busy} style={busy ? btnDisabled : btnPrimary}>{busy ? "Saving…" : "Save write-up"}</button>
        {status && <p role="status" style={{ fontSize: 13, color: theme.inkSoft }}>{status}</p>}
      </form>
    </Panel>
    <Panel title="Owner write-up history" subtitle="Private records entered by the verified owner account.">
      {records.length === 0 ? <EmptyState text="No owner write-ups recorded yet." /> : <div style={{ display: "grid", gap: 10 }}>{records.map(record => <details key={record.id} style={{ ...listRow, display: "block" }}><summary style={{ cursor: "pointer" }}><strong>{record.participant}</strong> · {record.incidentDate}</summary><div style={{ marginTop: 9, fontSize: 13, whiteSpace: "pre-wrap", lineHeight: 1.6 }}><div><strong>Offense or violation:</strong> {record.offense}</div><div><strong>Consequence:</strong> {record.consequence}</div>{record.notes && <div><strong>Notes:</strong> {record.notes}</div>}<div style={{ color: theme.inkSoft }}>Recorded by: {record.recordedBy} · {fmtTime(record.createdAt)}</div></div></details>)}</div>}
    </Panel>
  </div>;
}

function ParticipantPayments({ data, persist, addAudit }) {
  const [form, setForm] = useState({ participant: "", paymentType: "", paymentDate: "", amount: "", monthCovered: "", monthPortion: "", moveInDate: "", termsDiscussed: "", discussionDate: "", notes: "" });
  const [charge, setCharge] = useState({ participant: "", month: "", amountDue: "900", dueDate: "", notes: "" });
  const [busy, setBusy] = useState(false);
  const [chargeBusy, setChargeBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [chargeMessage, setChargeMessage] = useState("");
  const set = (key, value) => setForm(current => ({ ...current, [key]: value }));
  const names = [...new Set((data.tenants || []).filter(t => t.active || t.approvalStatus === "approved").map(t => t.name?.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const entries = [...(data.payments || [])].sort((a, b) => b.paymentDate.localeCompare(a.paymentDate) || b.createdAt - a.createdAt);
  const charges = [...(data.monthlyCharges || [])].sort((a, b) => b.month.localeCompare(a.month) || a.participant.localeCompare(b.participant));
  const participants = [...new Set([...names, ...entries.map(entry => entry.participant).filter(Boolean), ...charges.map(entry => entry.participant).filter(Boolean)])].sort((a, b) => a.localeCompare(b));
  const money = value => Number(value || 0).toLocaleString("en-US", { style: "currency", currency: "USD" });
  const dateParts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const today = `${dateParts.find(part => part.type === "year")?.value}-${dateParts.find(part => part.type === "month")?.value}-${dateParts.find(part => part.type === "day")?.value}`;
  const monthLabel = month => new Date(`${month}-01T12:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" });
  const saveCharge = async event => {
    event.preventDefault();
    const participant = charge.participant.trim();
    const amountDue = Number(charge.amountDue);
    if (!participant || !/^\d{4}-(0[1-9]|1[0-2])$/.test(charge.month) || !/^\d+(\.\d{1,2})?$/.test(charge.amountDue) || !Number.isFinite(amountDue) || amountDue <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(charge.dueDate)) {
      setChargeMessage("Enter a participant, month, amount owed, and due date."); return;
    }
    if (charge.dueDate.slice(0, 7) !== charge.month) { setChargeMessage("The due date must fall within the selected month."); return; }
    if (charges.some(row => row.participant.toLowerCase() === participant.toLowerCase() && row.month === charge.month)) { setChargeMessage("This participant already has an amount due for this month. Edit that record below if the amount changed."); return; }
    setChargeBusy(true); setChargeMessage("");
    const next = JSON.parse(JSON.stringify(data));
    next.monthlyCharges = next.monthlyCharges || [];
    next.monthlyCharges.push({ id: uid(), participant, participantId: next.tenants.find(t => t.name?.toLowerCase() === participant.toLowerCase())?.id || "", month: charge.month, amountDue, dueDate: charge.dueDate, notes: charge.notes.trim(), createdAt: Date.now() });
    addAudit(next, GOOGLE_OWNER_EMAIL, "monthly_balance_created", `Amount due recorded for ${participant}, ${charge.month}: ${money(amountDue)}.`);
    const saved = await persist(next);
    setChargeBusy(false);
    if (saved) { setCharge({ participant: "", month: "", amountDue: "900", dueDate: "", notes: "" }); setChargeMessage("Monthly amount due saved."); }
    else setChargeMessage("Amount due did not save. Reconnect as Owner and try again.");
  };
  const updateCharge = async (row, amountText, dueDate, notes) => {
    const amountDue = Number(amountText);
    if (!/^\d+(\.\d{1,2})?$/.test(amountText) || amountDue <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || dueDate.slice(0, 7) !== row.month) { setChargeMessage("Enter a positive amount and a due date within this month."); return false; }
    setChargeBusy(true); setChargeMessage("");
    const next = JSON.parse(JSON.stringify(data));
    next.monthlyCharges = next.monthlyCharges.map(item => item.id === row.id ? { ...item, amountDue, dueDate, notes: notes.trim(), updatedAt: Date.now() } : item);
    addAudit(next, GOOGLE_OWNER_EMAIL, "monthly_balance_updated", `Amount due updated for ${row.participant}, ${row.month}: ${money(amountDue)}.`);
    const saved = await persist(next);
    setChargeBusy(false); setChargeMessage(saved ? "Monthly amount due updated." : "Change did not save. Reconnect as Owner and try again.");
    return saved;
  };
  const save = async (event) => {
    event.preventDefault();
    const participant = form.participant.trim();
    const amount = Number(form.amount);
    const monthly = form.paymentType === "Monthly program fee";
    if (!participant || !["Deposit", "Administrative/application fee", "Monthly program fee"].includes(form.paymentType) || !/^\d{4}-\d{2}-\d{2}$/.test(form.paymentDate) || !/^\d+(\.\d{1,2})?$/.test(form.amount) || !Number.isFinite(amount) || amount <= 0 || (monthly && (!/^\d{4}-\d{2}$/.test(form.monthCovered) || !["Full month", "Half month", "Partial month"].includes(form.monthPortion))) || !["Yes", "No"].includes(form.termsDiscussed)) {
      setMessage("Complete participant, payment type, date, amount, and discussion status. Monthly fees also need a month and coverage choice.");
      return;
    }
    setBusy(true); setMessage("");
    const next = JSON.parse(JSON.stringify(data));
    next.payments = next.payments || [];
    next.payments.push({ id: uid(), participant, participantId: next.tenants.find(t => t.name?.toLowerCase() === participant.toLowerCase())?.id || "", paymentType: form.paymentType, paymentDate: form.paymentDate, amount, monthCovered: monthly ? form.monthCovered : "", monthPortion: monthly ? form.monthPortion : "", moveInDate: form.moveInDate, termsDiscussed: form.termsDiscussed, discussionDate: form.termsDiscussed === "Yes" ? form.discussionDate : "", notes: form.notes.trim(), createdAt: Date.now() });
    addAudit(next, GOOGLE_OWNER_EMAIL, "participant_payment_recorded", `${form.paymentType} payment recorded for ${participant} on ${form.paymentDate}.`);
    const saved = await persist(next);
    setBusy(false);
    if (saved) {
      setForm({ participant: "", paymentType: "", paymentDate: "", amount: "", monthCovered: "", monthPortion: "", moveInDate: "", termsDiscussed: "", discussionDate: "", notes: "" });
      setMessage("Payment saved to the private Google Sheet.");
    } else setMessage("Payment did not save. Reconnect as Owner and try again.");
  };
  return <div>
    <Panel title="Set monthly amount owed" subtitle="Create one amount due for each participant and month. Enter a partial-month amount when appropriate. The due date controls the overdue label.">
      <form onSubmit={saveCharge}>
        <Field label="Participant name"><input list="payment-participants" required maxLength={120} value={charge.participant} onChange={e => setCharge(current => ({ ...current, participant: e.target.value }))} style={input} placeholder="Select or enter participant name" /></Field>
        <div className="two-col-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <Field label="Month owed"><input required type="month" value={charge.month} onChange={e => setCharge(current => ({ ...current, month: e.target.value, dueDate: e.target.value ? `${e.target.value}-01` : "" }))} style={input} /></Field>
          <Field label="Amount owed ($)"><input required type="number" min="0.01" step="0.01" value={charge.amountDue} onChange={e => setCharge(current => ({ ...current, amountDue: e.target.value }))} style={input} /></Field>
          <Field label="Due date"><input required type="date" value={charge.dueDate} onChange={e => setCharge(current => ({ ...current, dueDate: e.target.value }))} style={input} /></Field>
        </div>
        <Field label="Notes or payment plan"><textarea maxLength={2000} value={charge.notes} onChange={e => setCharge(current => ({ ...current, notes: e.target.value }))} style={{ ...input, minHeight: 76, resize: "vertical" }} placeholder="Written agreement, next installment date, and follow-up" /></Field>
        <button type="submit" disabled={chargeBusy} style={chargeBusy ? btnDisabled : btnPrimary}>{chargeBusy ? "Saving…" : "Save amount owed"}</button>
        {chargeMessage && <p role="status" style={{ fontSize: 13, color: theme.inkSoft }}>{chargeMessage}</p>}
      </form>
    </Panel>
    <Panel title="Record participant payment" subtitle="Record each payment received, including multiple partial payments toward the same month. Use the same participant name and month as the amount owed.">
      <form onSubmit={save}>
        <Field label="Participant name"><input list="payment-participants" value={form.participant} onChange={e => set("participant", e.target.value)} required maxLength={120} autoComplete="off" placeholder="Select or enter participant name" style={input} /></Field>
        <datalist id="payment-participants">{names.map(name => <option key={name} value={name} />)}</datalist>
        <div className="two-col-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <Field label="Payment type"><select required value={form.paymentType} onChange={e => set("paymentType", e.target.value)} style={input}><option value="">Select type</option><option>Deposit</option><option>Administrative/application fee</option><option>Monthly program fee</option></select></Field>
          <Field label="Date paid"><input required type="date" value={form.paymentDate} onChange={e => set("paymentDate", e.target.value)} style={input} /></Field>
          <Field label="Amount paid ($)"><input required type="number" min="0.01" step="0.01" value={form.amount} onChange={e => set("amount", e.target.value)} style={input} placeholder="0.00" /></Field>
          <Field label="Move-in date"><input type="date" value={form.moveInDate} onChange={e => set("moveInDate", e.target.value)} style={input} /></Field>
        </div>
        {form.paymentType === "Monthly program fee" && <div className="two-col-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <Field label="Month covered"><input required type="month" value={form.monthCovered} onChange={e => set("monthCovered", e.target.value)} style={input} /></Field>
          <Field label="Month paid"><select required value={form.monthPortion} onChange={e => set("monthPortion", e.target.value)} style={input}><option value="">Select coverage</option><option>Full month</option><option>Half month</option><option>Partial month</option></select></Field>
        </div>}
        <div className="two-col-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <Field label="Sat down and discussed terms?"><select required value={form.termsDiscussed} onChange={e => set("termsDiscussed", e.target.value)} style={input}><option value="">Select</option><option>Yes</option><option>No</option></select></Field>
          {form.termsDiscussed === "Yes" && <Field label="Date discussed"><input type="date" value={form.discussionDate} onChange={e => set("discussionDate", e.target.value)} style={input} /></Field>}
        </div>
        <Field label="Notes or payment-plan details"><textarea value={form.notes} onChange={e => set("notes", e.target.value)} maxLength={2000} style={{ ...input, minHeight: 88, resize: "vertical" }} placeholder="Terms discussed, agreed payment dates, and follow-up" /></Field>
        <button type="submit" disabled={busy} style={busy ? btnDisabled : btnPrimary}>{busy ? "Saving…" : "Save payment"}</button>
        {message && <p role="status" style={{ fontSize: 13, color: theme.inkSoft }}>{message}</p>}
      </form>
    </Panel>
    <Panel title="Monthly balances" subtitle="Remaining balance equals amount owed minus all monthly payments recorded for the same participant and month. Deposits and application fees stay separate. Overdue means the due date passed with a balance outstanding. Late fees are not added automatically.">
      {charges.length === 0 ? <EmptyState text="No monthly amounts owed recorded yet. Add a participant and month above to begin tracking balances." /> : <div style={{ display: "grid", gap: 10 }}>{charges.map(row => {
        const paid = entries.filter(entry => entry.paymentType === "Monthly program fee" && entry.monthCovered === row.month && entry.participant?.toLowerCase() === row.participant.toLowerCase()).reduce((sum, entry) => sum + Number(entry.amount || 0), 0);
        const remaining = Math.max(0, Math.round((Number(row.amountDue) - paid) * 100) / 100);
        const overdue = remaining > 0 && row.dueDate < today;
        return <MonthlyBalanceRow key={row.id} row={row} paid={paid} remaining={remaining} overdue={overdue} money={money} monthLabel={monthLabel} updateCharge={updateCharge} chargeBusy={chargeBusy} />;
      })}</div>}
    </Panel>
    <Panel title="Participant payment overview" subtitle="Totals reflect payments recorded here. An empty deposit means no deposit payment has been entered.">
      {participants.length === 0 ? <EmptyState text="No participants or payments recorded yet." /> : <div style={{ display: "grid", gap: 9 }}>{participants.map(name => {
        const personal = entries.filter(entry => entry.participant?.toLowerCase() === name.toLowerCase());
        const total = type => personal.filter(entry => entry.paymentType === type).reduce((sum, entry) => sum + Number(entry.amount || 0), 0);
        const latest = personal[0];
        return <div key={name} style={{ ...listRow, alignItems: "flex-start", flexDirection: "column", gap: 4 }}><strong>{name}</strong><span style={{ fontSize: 13 }}>Deposit: {personal.some(entry => entry.paymentType === "Deposit") ? money(total("Deposit")) : "No payment recorded"} · Administrative/application fee: {money(total("Administrative/application fee"))} · Monthly fees: {money(total("Monthly program fee"))}</span><span style={{ fontSize: 12, color: theme.inkSoft }}>Move-in: {personal.find(entry => entry.moveInDate)?.moveInDate || "Not recorded here"} · Terms discussed: {personal.find(entry => entry.termsDiscussed === "Yes") ? "Yes" : latest?.termsDiscussed || "Not recorded"}</span></div>;
      })}</div>}
    </Panel>
    <Panel title="Payment history" subtitle="Payments appear by date paid. A full-month label describes the recorded coverage, not an automatic balance calculation.">
      {entries.length === 0 ? <EmptyState text="No participant payments recorded yet." /> : <div style={{ display: "grid", gap: 10 }}>{entries.map(entry => <details key={entry.id} style={{ ...listRow, display: "block" }}><summary style={{ cursor: "pointer" }}><strong>{entry.participant}</strong> · {entry.paymentType} · {money(entry.amount)} · {entry.paymentDate}</summary><div style={{ marginTop: 9, fontSize: 13, lineHeight: 1.6 }}>
        {entry.monthCovered && <div>Month covered: {entry.monthCovered} · {entry.monthPortion}</div>}
        <div>Move-in date: {entry.moveInDate || "Not entered"}</div><div>Terms discussed: {entry.termsDiscussed}{entry.discussionDate ? ` · ${entry.discussionDate}` : ""}</div>
        {entry.notes && <div style={{ whiteSpace: "pre-wrap" }}>Notes: {entry.notes}</div>}
      </div></details>)}</div>}
    </Panel>
  </div>;
}

function MonthlyBalanceRow({ row, paid, remaining, overdue, money, monthLabel, updateCharge, chargeBusy }) {
  const [editing, setEditing] = useState(false);
  const [amount, setAmount] = useState(String(row.amountDue));
  const [dueDate, setDueDate] = useState(row.dueDate);
  const [notes, setNotes] = useState(row.notes || "");
  return <div style={{ ...listRow, display: "block", lineHeight: 1.6 }}>
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}><strong>{row.participant} · {monthLabel(row.month)}</strong><Badge tone={overdue ? "red" : remaining ? "amber" : "accent"}>{overdue ? "Overdue" : remaining ? "Balance due" : "Paid in full"}</Badge></div>
    <div style={{ fontSize: 13 }}>Owed: {money(row.amountDue)} · Paid: {money(paid)} · Remaining: <strong>{money(remaining)}</strong>{paid > Number(row.amountDue) ? ` · Overpaid: ${money(paid - Number(row.amountDue))}` : ""}</div>
    <div style={{ fontSize: 12, color: theme.inkSoft }}>Due: {row.dueDate}</div>
    {row.notes && !editing && <div style={{ fontSize: 13, whiteSpace: "pre-wrap" }}>Notes / plan: {row.notes}</div>}
    {!editing ? <button type="button" onClick={() => setEditing(true)} style={{ ...tabInactive, marginTop: 8 }}>Edit amount or plan</button> : <form onSubmit={async event => { event.preventDefault(); if (await updateCharge(row, amount, dueDate, notes)) setEditing(false); }} style={{ marginTop: 10 }}>
      <div className="two-col-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}><Field label="Amount owed ($)"><input required type="number" min="0.01" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} style={input} /></Field><Field label="Due date"><input required type="date" value={dueDate} onChange={e => setDueDate(e.target.value)} style={input} /></Field></div>
      <Field label="Notes or payment plan"><textarea maxLength={2000} value={notes} onChange={e => setNotes(e.target.value)} style={{ ...input, minHeight: 72, resize: "vertical" }} /></Field>
      <button disabled={chargeBusy} type="submit" style={chargeBusy ? btnDisabled : btnPrimary}>Save changes</button> <button type="button" onClick={() => setEditing(false)} style={tabInactive}>Cancel</button>
    </form>}
  </div>;
}

function UATestLog({ data, persist, addAudit }) {
  const [participant, setParticipant] = useState("");
  const [testDate, setTestDate] = useState("");
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const names = [...new Set((data.tenants || []).map(t => t.name?.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const records = [...(data.uaTests || [])].sort((a, b) => b.testDate.localeCompare(a.testDate) || b.createdAt - a.createdAt);
  const save = async (event) => {
    event.preventDefault();
    const name = participant.trim();
    if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(testDate) || !Number.isFinite(new Date(`${testDate}T12:00:00`).getTime()) || !["Negative", "Positive", "Inconclusive", "Pending"].includes(result)) {
      setMessage("Enter a participant, test date, and result.");
      return;
    }
    setBusy(true);
    setMessage("");
    const next = JSON.parse(JSON.stringify(data));
    next.uaTests = next.uaTests || [];
    const record = { id: uid(), participant: name, participantId: next.tenants.find(t => t.name?.toLowerCase() === name.toLowerCase())?.id || "", testDate, result, createdAt: Date.now() };
    next.uaTests.push(record);
    addAudit(next, GOOGLE_OWNER_EMAIL, "ua_test_recorded", `UA test recorded for ${name} on ${testDate}.`);
    const saved = await persist(next);
    setBusy(false);
    if (saved) {
      setParticipant(""); setTestDate(""); setResult("");
      setMessage("UA test saved to the private Google Sheet.");
    } else {
      setMessage("The UA test did not save. Reconnect as Owner, then try again.");
    }
  };
  return <div>
    <Panel title="Record a UA test" subtitle="Enter one test at a time. Results stay in the restricted owner workbook.">
      <form onSubmit={save}>
        <Field label="Participant name"><input list="ua-participants" value={participant} onChange={e => setParticipant(e.target.value)} required maxLength={120} autoComplete="off" style={input} placeholder="Select or enter participant name" /></Field>
        <datalist id="ua-participants">{names.map(name => <option key={name} value={name} />)}</datalist>
        <div className="two-col-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <Field label="Date of test"><input type="date" value={testDate} onChange={e => setTestDate(e.target.value)} required style={input} /></Field>
          <Field label="Result"><select value={result} onChange={e => setResult(e.target.value)} required style={input}><option value="">Select result</option><option value="Negative">Negative</option><option value="Positive">Positive</option><option value="Inconclusive">Inconclusive</option><option value="Pending">Pending</option></select></Field>
        </div>
        <button type="submit" disabled={busy} style={busy ? btnDisabled : btnPrimary}>{busy ? "Saving…" : "Save UA test"}</button>
        {message && <p role="status" style={{ fontSize: 13, color: theme.inkSoft }}>{message}</p>}
      </form>
    </Panel>
    <Panel title="UA test history" subtitle="Most recent test dates appear first.">
      {records.length === 0 ? <EmptyState text="No UA tests recorded yet." /> : <div style={{ display: "grid", gap: 8 }}>{records.map(record => <div key={record.id} style={listRow}><span><strong>{record.participant}</strong><span style={{ display: "block", fontSize: 12, color: theme.inkSoft }}>{record.testDate}</span></span><Badge tone={record.result === "Positive" ? "red" : record.result === "Negative" ? "accent" : "amber"}>{record.result}</Badge></div>)}</div>}
    </Panel>
  </div>;
}

function TodayTab({ data }) {
  const active = data.tenants.filter(t => t.active);
  const rows = active.map(t => {
    const events = data.checkins.filter(c => c.tenantId === t.id).sort((a, b) => b.timestamp - a.timestamp);
    const last = events[0];
    return { tenant: t, last };
  });
  const lateToday = data.checkins.filter(c => c.type === "in" && !c.onTime &&
    new Date(c.timestamp).toDateString() === new Date().toDateString());

  return (
    <div>
      <div className="stats-grid" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10, marginBottom: 16 }}>
        <StatCard label="Active participants" value={active.length} />
        <StatCard label="Checked in now" value={rows.filter(r => r.last?.type === "in").length} />
        <StatCard label="Late arrivals today" value={lateToday.length} tone={lateToday.length ? "amber" : "accent"} />
      </div>
      <Panel title="Participant status">
        {rows.length === 0 ? <EmptyState text="No active participants yet." /> : (
          <div style={{ display: "grid", gap: 6 }}>
            {rows.map(({ tenant, last }) => (
              <div key={tenant.id} style={listRow}>
                <span>
                  <span style={{ fontWeight: 500, display: "block" }}>{tenant.name}</span>
                  <span style={{ fontSize: 12, color: theme.inkSoft }}>{tenant.room && tenant.bed ? `Room ${tenant.room} · Bed ${tenant.bed}` : "Assignment pending"}</span>
                </span>
                <span style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: theme.inkSoft }}>
                  {last ? `${last.type === "in" ? "In" : "Out"} · ${fmtTime(last.timestamp)}` : "No activity yet"}
                  {last?.type === "in" && !last.onTime && <Badge tone="amber">Late</Badge>}
                </span>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}

function MaintenanceTab({ data }) {
  const requests = (data.maintenance || []).sort((a, b) => b.createdAt - a.createdAt);
  return <Panel title="Maintenance requests" subtitle="Emergency issues should be handled immediately; participants must not attempt unauthorized repairs.">
    {requests.length === 0 ? <EmptyState text="No maintenance requests have been submitted." /> : <div style={{ display: "grid", gap: 8 }}>{requests.map(r => <div key={r.id} style={{ ...listRow, alignItems: "flex-start", flexDirection: "column", gap: 4 }}><strong>{r.priority.toUpperCase()} · {r.location}</strong><span>{r.description}</span><span style={{ fontSize: 12, color: theme.inkSoft }}>{fmtTime(r.createdAt)} · Status: {r.status}</span></div>)}</div>}
  </Panel>;
}

function HouseReportsTab({ data }) {
  const daily = (data.dailyReports || []).sort((a, b) => b.createdAt - a.createdAt);
  const incidents = (data.incidentReports || []).sort((a, b) => b.createdAt - a.createdAt);
  const ReportRows = ({ reports, empty }) => reports.length === 0 ? <EmptyState text={empty} /> : <div style={{ display: "grid", gap: 8 }}>{reports.map(r => <div key={r.id} style={{ ...listRow, alignItems: "flex-start", flexDirection: "column", gap: 4 }}><strong>{r.managerName} · {fmtTime(r.createdAt)}</strong><span style={{ whiteSpace: "pre-wrap" }}>{r.summary}</span>{r.residents && <span style={{ fontSize: 12, color: theme.inkSoft }}>Participants involved: {r.residents}</span>}</div>)}</div>;
  return <div><Panel title="Daily reports" subtitle="Submitted by the House Manager for Owner review."><ReportRows reports={daily} empty="No daily reports submitted." /></Panel><Panel title="Incident reports" subtitle="Document facts, actions taken, and items requiring Owner follow-up."><ReportRows reports={incidents} empty="No incident reports submitted." /></Panel></div>;
}

function StaffRecordsTab({ data }) {
  const records = [...(data.staffForms || [])].sort((a, b) => b.createdAt - a.createdAt);
  return <Panel title="Staff accountability and safety records" subtitle="Restricted to the authorized program-team workspace. Review the complete facts before taking a program decision. A saved record does not itself serve a legal notice.">
    {records.length === 0 ? <EmptyState text="No staff forms have been submitted." /> : <div style={{ display: "grid", gap: 12 }}>{records.map(record => <details key={record.id} style={{ background: theme.bg, padding: 12, borderRadius: 8 }}>
      <summary style={{ cursor: "pointer", fontWeight: 600 }}>{record.formLabel} · {record.fields?.participant || "No participant"} · {fmtTime(record.createdAt)}</summary>
      <dl className="staff-record-details">{Object.entries(record.fields || {}).map(([key, value]) => <React.Fragment key={key}><dt>{key.replace(/([A-Z])/g, " $1")}</dt><dd>{Array.isArray(value) ? value.join(", ") : String(value || "—")}</dd></React.Fragment>)}</dl>
    </details>)}</div>}
  </Panel>;
}

function HouseManagerPortal({ ownerToken = null }) {
  const [tab, setTab] = useState("daily");
  const [code, setCode] = useState("");
  const [verifiedCode, setVerifiedCode] = useState("");
  const [checkingCode, setCheckingCode] = useState(false);
  const [accessError, setAccessError] = useState("");
  const [form, setForm] = useState({ managerName: "", residents: "", summary: "", actionTaken: "" });
  const [status, setStatus] = useState("");
  const unlock = async event => {
    event.preventDefault();
    setAccessError(""); setCheckingCode(true);
    try {
      const response = await fetch("/api/staff-access", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accessCode: code }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "The code could not be verified.");
      setVerifiedCode(code);
      setCode("");
    } catch (error) { setAccessError(error.message || "The code could not be verified."); }
    finally { setCheckingCode(false); }
  };
  if (!ownerToken && !verifiedCode) return <Panel title="Authorized staff access" subtitle="Enter your assigned code to unlock the daily report, incident report, and staff forms.">
    <form onSubmit={unlock}>
      <Field label="Staff access code"><input type="password" inputMode="numeric" autoComplete="off" value={code} onChange={e => setCode(e.target.value)} style={input} /></Field>
      <button type="submit" disabled={!code || checkingCode} style={code && !checkingCode ? btnPrimary : btnDisabled}>{checkingCode ? "Checking…" : "Unlock staff tools"}</button>
      {accessError && <p role="alert" style={{ color: theme.red, fontSize: 13 }}>{accessError}</p>}
    </form>
  </Panel>;
  const submit = async () => {
    setStatus("Submitting…");
    try {
      const response = await fetch("/api/public-submit", { method: "POST", headers: { "Content-Type": "application/json", ...(ownerToken ? { Authorization: `Bearer ${ownerToken}` } : {}) }, body: JSON.stringify({ type: tab === "daily" ? "manager-daily" : "manager-incident", accessCode: verifiedCode, ...form }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Report could not be submitted.");
      setStatus("Report sent securely to the Owner workspace.");
      setForm({ managerName: form.managerName, residents: "", summary: "", actionTaken: "" });
    } catch (error) { setStatus(error.message || "Report could not be submitted."); }
  };
  const ready = form.managerName && form.summary;
  return <div><div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}><button onClick={() => setTab("daily")} style={tab === "daily" ? tabActive : tabInactive}>Daily report</button><button onClick={() => setTab("incident")} style={tab === "incident" ? tabActive : tabInactive}>Incident report</button><button onClick={() => setTab("staff")} style={tab === "staff" ? tabActive : tabInactive}>Staff forms</button>{!ownerToken && <button onClick={() => { setVerifiedCode(""); setTab("daily"); }} style={tabInactive}>Lock staff tools</button>}</div>{tab === "staff" ? <StaffForms accessCode={verifiedCode} ownerToken={ownerToken} /> : <Panel title={tab === "daily" ? "House Manager daily report" : "House Manager incident report"} subtitle="This private submission goes directly to the Owner workspace. Do not include information that is not necessary for program follow-up."><Field label="Your name"><input value={form.managerName} onChange={e => setForm({ ...form, managerName: e.target.value })} style={input} /></Field><Field label="Participants involved (if applicable)"><input value={form.residents} onChange={e => setForm({ ...form, residents: e.target.value })} style={input} /></Field><Field label={tab === "daily" ? "Daily report" : "What happened?"}><textarea value={form.summary} onChange={e => setForm({ ...form, summary: e.target.value })} style={{ ...input, minHeight: 110, resize: "vertical" }} /></Field><Field label="Action taken / Owner follow-up needed (optional)"><textarea value={form.actionTaken} onChange={e => setForm({ ...form, actionTaken: e.target.value })} style={{ ...input, minHeight: 76, resize: "vertical" }} /></Field><button onClick={submit} disabled={!ready} style={ready ? btnPrimary : btnDisabled}>Send report to Owner</button>{status && <p role="status" style={{ color: theme.inkSoft, fontSize: 13 }}>{status}</p>}</Panel>}</div>;
}

function ResidentOvernightRequest() {
  const [residentTab, setResidentTab] = useState("overnight");
  const [form, setForm] = useState({ name: "", phone: "", requestedDate: "", departureTime: "", returnDate: "", destination: "", address: "", hostName: "", hostRelationship: "", reason: "" });
  const [consent, setConsent] = useState(false);
  const [status, setStatus] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const departureAt = form.requestedDate && form.departureTime ? new Date(`${form.requestedDate}T${form.departureTime}`).getTime() : NaN;
  const canSubmit = Object.values(form).every(value => value.trim()) && form.returnDate >= form.requestedDate && departureAt >= Date.now() + 86400000 && consent;
  const submit = async () => {
    setSubmitting(true); setStatus("");
    try {
      const response = await fetch("/api/public-submit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "overnight", ...form, departureAt: new Date(departureAt).toISOString(), consentDrugTest: consent, policyAcknowledged: consent }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Your request could not be submitted.");
      setStatus("Your overnight request was submitted for program-team approval.");
      setForm({ name: "", phone: "", requestedDate: "", departureTime: "", returnDate: "", destination: "", address: "", hostName: "", hostRelationship: "", reason: "" }); setConsent(false);
    } catch (error) { setStatus(error.message || "Your request could not be submitted."); }
    finally { setSubmitting(false); }
  };
  return <>
    <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
      <button onClick={() => setResidentTab("overnight")} style={residentTab === "overnight" ? tabActive : tabInactive}><Moon size={14} style={{ marginRight: 5, verticalAlign: -2 }} />Overnight stay</button>
      <button onClick={() => setResidentTab("maintenance")} style={residentTab === "maintenance" ? tabActive : tabInactive}><Wrench size={14} style={{ marginRight: 5, verticalAlign: -2 }} />Maintenance request</button>
    </div>
    {residentTab === "overnight" && <Panel title="Overnight stay request" subtitle="Your request is reviewed by the program team before it is approved.">
    <Field label="Full name"><input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} style={input} /></Field>
    <Field label="Phone number"><input value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} style={input} /></Field>
    <div className="two-col-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}><Field label="Leaving"><input type="date" value={form.requestedDate} onChange={e => setForm({ ...form, requestedDate: e.target.value })} style={input} /></Field><Field label="Returning"><input type="date" value={form.returnDate} onChange={e => setForm({ ...form, returnDate: e.target.value })} style={input} /></Field></div>
    <Field label="Departure time (Austin time)"><input type="time" required value={form.departureTime} onChange={e => setForm({ ...form, departureTime: e.target.value })} style={input} /></Field>
    <Field label="Stay location"><input required value={form.destination} onChange={e => setForm({ ...form, destination: e.target.value })} style={input} placeholder="City and place you will stay" /></Field>
    <Field label="Street address"><input required value={form.address} onChange={e => setForm({ ...form, address: e.target.value })} style={input} placeholder="Street, city, state and ZIP" /></Field>
    <div className="two-col-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
      <Field label="Person you are staying with"><input required value={form.hostName} onChange={e => setForm({ ...form, hostName: e.target.value })} style={input} /></Field>
      <Field label="Relationship to this person"><input required value={form.hostRelationship} onChange={e => setForm({ ...form, hostRelationship: e.target.value })} style={input} /></Field>
    </div>
    <Field label="Reason for overnight stay"><textarea required value={form.reason} onChange={e => setForm({ ...form, reason: e.target.value })} style={{ ...input, minHeight: 70, resize: "vertical" }} /></Field>
    <CheckField label="I understand that staff must approve my overnight stay at least 24 hours before I leave, I must have been in the program for more than 10 days before requesting an overnight stay, and I agree to drug and alcohol testing when I return. This request does not grant approval." checked={consent} onChange={setConsent} />
    {form.requestedDate && form.departureTime && departureAt < Date.now() + 86400000 && <p role="alert" style={{ color: theme.inkSoft, fontSize: 13 }}>Choose a departure at least 24 hours from now.</p>}
    <button disabled={!canSubmit || submitting} onClick={submit} style={canSubmit && !submitting ? btnPrimary : btnDisabled}>{submitting ? "Submitting…" : "Submit request"}</button>
    {status && <p style={{ color: theme.inkSoft, fontSize: 13, marginTop: 12 }}>{status}</p>}
    </Panel>}
    {residentTab === "maintenance" && <MaintenanceRequest />}
  </>;
}

function MaintenanceRequest() {
  const [form, setForm] = useState({ name: "", phone: "", location: "", priority: "routine", description: "" });
  const [status, setStatus] = useState("");
  const submit = async () => {
    setStatus("Submitting…");
    const response = await fetch("/api/public-submit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "maintenance", ...form }) });
    const result = await response.json();
    setStatus(response.ok ? "Maintenance request submitted. Do not attempt repairs yourself. For an emergency, contact the house manager or emergency services immediately." : (result.error || "Request could not be submitted."));
  };
  const ready = form.name && form.phone && form.location && form.description;
  return <Panel title="Maintenance request" subtitle="Report leaks, electrical hazards, lock failures, sewage backup, fire/smoke, or other property concerns promptly.">
    <Field label="Full name"><input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} style={input} /></Field>
    <Field label="Phone number"><input value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} style={input} /></Field>
    <Field label="Location of issue"><input value={form.location} onChange={e => setForm({ ...form, location: e.target.value })} style={input} placeholder="Room 201, bathroom" /></Field>
    <Field label="Priority"><select value={form.priority} onChange={e => setForm({ ...form, priority: e.target.value })} style={input}><option value="emergency">Emergency</option><option value="urgent">Urgent</option><option value="routine">Routine</option></select></Field>
    <Field label="Describe the problem"><textarea value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} style={{ ...input, minHeight: 80 }} /></Field>
    <button disabled={!ready} onClick={submit} style={ready ? btnPrimary : btnDisabled}><Wrench size={15} style={{ marginRight: 6, verticalAlign: -2 }} />Submit maintenance request</button>
    {status && <p style={{ color: theme.inkSoft, fontSize: 13, marginTop: 12 }}>{status}</p>}
  </Panel>;
}

function AssignmentsTab({ data, persist, addAudit }) {
  const active = data.tenants.filter(t => t.active);
  const totalBeds = 8;
  const assignedBeds = active.filter(t => t.room && t.bed).length;
  const roomBedCounts = active.reduce((counts, t) => {
    if (t.room && t.bed) counts[t.room.trim().toLowerCase()] = (counts[t.room.trim().toLowerCase()] || 0) + 1;
    return counts;
  }, {});
  const [assignments, setAssignments] = useState(() => Object.fromEntries(active.map(t => [t.id, { room: t.room || "", bed: t.bed || "" }])));
  const [message, setMessage] = useState("");

  const save = async (tenant) => {
    const assignment = assignments[tenant.id] || { room: "", bed: "" };
    const room = assignment.room.trim();
    const bed = assignment.bed.trim();
    if (!room || !bed) {
      setMessage("Enter both a room and bed before saving.");
      return;
    }
    const conflict = active.find(t => t.id !== tenant.id && (t.room || "").toLowerCase() === room.toLowerCase() && (t.bed || "").toLowerCase() === bed.toLowerCase());
    if (conflict) {
      setMessage(`Room ${room}, Bed ${bed} is already assigned to ${conflict.name}.`);
      return;
    }
    const roomCount = roomBedCounts[room.toLowerCase()] || 0;
    const currentRoom = (tenant.room || "").trim().toLowerCase();
    if (currentRoom !== room.toLowerCase() && roomCount >= 2) {
      setMessage(`Room ${room} is already at its two-bed capacity.`);
      return;
    }
    const next = JSON.parse(JSON.stringify(data));
    const record = next.tenants.find(t => t.id === tenant.id);
    record.room = room;
    record.bed = bed;
    addAudit(next, next.settings.managerName, "room_bed_assigned", `Assigned ${tenant.name} to Room ${room}, Bed ${bed}.`);
    await persist(next);
    setMessage(`${tenant.name} is assigned to Room ${room}, Bed ${bed}.`);
  };

  return (
    <Panel title="Room and bed assignments" subtitle="Four rooms with two beds each. Duplicate assignments and rooms over two participants are blocked.">
      <div className="stats-grid" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10, marginBottom: 16 }}>
        <StatCard label="Total beds" value={totalBeds} />
        <StatCard label="Occupied beds" value={assignedBeds} />
        <StatCard label="Available beds" value={Math.max(0, totalBeds - assignedBeds)} tone="amber" />
      </div>
      {message && <div role="status" style={{ background: theme.primarySoft, color: theme.primary, padding: "0.65rem 0.8rem", borderRadius: 8, fontSize: 13, marginBottom: 12 }}>{message}</div>}
      {active.length === 0 ? <EmptyState text="No active participants yet." /> : (
        <div style={{ display: "grid", gap: 10 }}>
          {active.map(tenant => {
            const assignment = assignments[tenant.id] || { room: "", bed: "" };
            return (
              <div key={tenant.id} style={{ background: theme.bg, borderRadius: 10, padding: "0.85rem" }}>
                <div style={{ fontWeight: 600, marginBottom: 8 }}>{tenant.name}</div>
                <div className="assignment-row" style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto", gap: 8, alignItems: "end" }}>
                  <Field label="Room">
                    <input value={assignment.room} onChange={e => setAssignments({ ...assignments, [tenant.id]: { ...assignment, room: e.target.value } })} style={input} placeholder="201" />
                  </Field>
                  <Field label="Bed">
                    <input value={assignment.bed} onChange={e => setAssignments({ ...assignments, [tenant.id]: { ...assignment, bed: e.target.value } })} style={input} placeholder="A" />
                  </Field>
                  <button onClick={() => save(tenant)} style={{ ...btnPrimary, marginBottom: 12 }}>Save assignment</button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Panel>
  );
}

function IntakeApprovalsTab({ data, persist, addAudit, addNotification, ownerToken }) {
  const pending = data.tenants.filter(t => t.approvalStatus === "pending").sort((a, b) => (a.submittedAt || 0) - (b.submittedAt || 0));
  const reviewed = data.tenants.filter(t => t.approvalStatus === "approved" || t.approvalStatus === "denied").sort((a, b) => (b.reviewedAt || 0) - (a.reviewedAt || 0)).slice(0, 15);
  const [finalTerms, setFinalTerms] = useState({});
  const [denialComments, setDenialComments] = useState({});
  const [denialBusyId, setDenialBusyId] = useState(null);
  const setDenialComment = (id, value) => setDenialComments(previous => ({ ...previous, [id]: value }));
  const [emailBusyId, setEmailBusyId] = useState(null);
  const setTerm = (id, key, value) => setFinalTerms(previous => ({ ...previous, [id]: { ...(previous[id] || {}), [key]: value } }));

  const sendCopy = async (recordId, savedData = data) => {
    if (emailBusyId) return;
    const next = JSON.parse(JSON.stringify(savedData));
    const record = next.tenants.find(t => t.id === recordId);
    if (!record || record.approvalStatus !== "approved" || !record.application) return;
    setEmailBusyId(recordId);
    try {
      const response = await fetch("/api/approved-intake-copy", {
        method: "POST",
        headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ recordId, force: Boolean(record.approvalCopyEmailSentAt) }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(result.error || "The intake copy could not be sent.");
      }
      record.approvalCopyEmailStatus = "sent";
      record.approvalCopyEmailSentAt = result.sentAt;
      record.approvalCopyEmailRecipient = result.recipient || GOOGLE_OWNER_EMAIL;
      const saved = await persist(next);
      window.alert(saved
        ? `Approved intake copy sent to ${GOOGLE_OWNER_EMAIL}. The complete form is archived in Google Sheets.`
        : `The email was sent to ${GOOGLE_OWNER_EMAIL}, but the sent status could not be saved to Google Sheets.`);
    } catch (failure) {
      record.approvalCopyEmailStatus = "failed";
      await persist(next);
      window.alert(`The intake approval and archive remain saved. The email copy was not sent. ${failure.message || "Try again after reconnecting as Owner."}`);
    } finally {
      setEmailBusyId(null);
    }
  };

  const decide = async (applicant, status) => {
    const next = JSON.parse(JSON.stringify(data));
    const record = next.tenants.find(t => t.id === applicant.id);
    if (status === "denied") record.denialComment = (denialComments[record.id] || "").trim();
    if (status === "approved") {
      const terms = { room: record.room, bed: record.bed, monthlyRate: record.monthlyRate, ...(finalTerms[record.id] || {}) };
      if (record.application) {
        if (!terms.room?.trim() || !terms.bed?.trim() || !terms.intakeMonth || !terms.programStartDate || !Number.isFinite(Number(terms.monthlyRate)) || Number(terms.monthlyRate) < 900 || !terms.reviewedWithParticipant || !terms.staffSignature?.trim()) {
          window.alert("Enter the intake month and year, confirmed room and bed, exact move-in date, monthly fee, confirm you reviewed these terms with the participant, and enter your Ashrei representative name before approval.");
          return;
        }
        record.room = terms.room.trim(); record.bed = terms.bed.trim();
        record.admissionDate = new Date(`${terms.programStartDate}T12:00:00`).getTime();
        record.monthlyRate = Number(terms.monthlyRate);
        record.application.finalTerms = { room: record.room, bed: record.bed, intakeMonth: terms.intakeMonth, programStartDate: terms.programStartDate, monthlyRate: record.monthlyRate, reviewedWithParticipant: true, ashreiRepresentative: terms.staffSignature.trim(), reviewedAt: Date.now() };
        record.feeAssignmentPending = false; record.leaseSigned = true;
      }
      const conflict = next.tenants.find(t => t.id !== record.id && t.active && (t.room || "").toLowerCase() === (record.room || "").toLowerCase() && (t.bed || "").toLowerCase() === (record.bed || "").toLowerCase());
      if (conflict) {
        window.alert(`Room ${record.room}, Bed ${record.bed} is already assigned to ${conflict.name}. Update the room and bed before approving this application.`);
        return;
      }
      record.active = true;
    }
    record.approvalStatus = status;
    record.reviewedAt = Date.now();
    record.reviewedBy = finalTerms[record.id]?.staffSignature?.trim() || next.settings.managerName;
    addAudit(next, next.settings.managerName, `intake_${status}`, `${status} intake application for ${record.name}.${status === "denied" && record.denialComment ? ` Private comment: ${record.denialComment}` : ""}`);
    if (record.email) {
      addNotification(next, record.email, "email", status === "approved"
        ? `Your program application has been approved. Your confirmed assignment is Room ${record.room}, Bed ${record.bed}. (Simulated email.)`
        : "Your residency application was not approved at this time. Please contact the program coordinator with any questions. (Simulated email.)");
    }
    const saved = await persist(next);
    if (!saved) {
      window.alert("The intake decision could not be saved to Google Sheets. Reconnect as Owner and try again.");
      return;
    }
    if (status === "approved" && record.application) await sendCopy(record.id, next);
    if (status === "denied") setDenialComments(previous => ({ ...previous, [record.id]: "" }));
  };

  const saveDenialComment = async (applicant) => {
    setDenialBusyId(applicant.id);
    const next = JSON.parse(JSON.stringify(data));
    const record = next.tenants.find(t => t.id === applicant.id && t.approvalStatus === "denied");
    if (!record) { setDenialBusyId(null); return; }
    record.denialComment = (denialComments[applicant.id] ?? record.denialComment ?? "").trim();
    addAudit(next, next.settings.managerName, "intake_denial_comment", `Updated private denial comment for ${record.name}.`);
    const saved = await persist(next);
    if (saved) setDenialComments(previous => ({ ...previous, [applicant.id]: record.denialComment }));
    else window.alert("The comment did not save. Reconnect as Owner and try again.");
    setDenialBusyId(null);
  };

  return (
    <div>
      <Panel title="Pending intake applications" subtitle={`Review the full packet and confirm final terms with the participant. Approval archives the full intake in Google Sheets and emails a copy to ${GOOGLE_OWNER_EMAIL}.`}>
        {pending.length === 0 ? <EmptyState text="No intake applications are waiting for review." /> : (
          <div style={{ display: "grid", gap: 10 }}>
            {pending.map(applicant => (
              <div key={applicant.id} style={{ ...listRow, alignItems: "flex-start", flexDirection: "column", gap: 8 }}>
                <div style={{ display: "flex", justifyContent: "space-between", width: "100%", gap: 12 }}>
                  <div>
                    <div style={{ fontWeight: 600 }}>{applicant.name}</div>
                    <div style={{ fontSize: 13, color: theme.inkSoft }}>{applicant.phone} · {applicant.email || "No email"}</div>
                    <div style={{ fontSize: 13, color: theme.inkSoft, marginTop: 3 }}>Submitted {fmtTime(applicant.submittedAt)} · Assignment {applicant.room && applicant.bed ? `Room ${applicant.room}, Bed ${applicant.bed}` : "pending"}</div>
                    <div style={{ fontSize: 13, color: theme.inkSoft, marginTop: 3 }}>Participant requested move-in: {applicant.application?.applicant?.preferredMoveIn || "Not provided"}</div>
                  </div>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button aria-label={`Approve ${applicant.name}`} onClick={() => decide(applicant, "approved")} style={btnSmallPrimary}><Check size={14} /></button>
                    <button aria-label={`Deny ${applicant.name}`} onClick={() => decide(applicant, "denied")} style={btnSmallDanger}><X size={14} /></button>
                  </div>
                </div>
                <Field label="Private denial comment (optional, visible to Owner only)"><textarea value={denialComments[applicant.id] || ""} onChange={e => setDenialComment(applicant.id, e.target.value)} style={{ ...input, minHeight: 62, resize: "vertical" }} placeholder="Example: Applicant withdrew after finding other housing." /></Field>
                {applicant.application && <>
                  <details style={{ width: "100%", fontSize: 13 }}><summary style={{ cursor: "pointer", fontWeight: 600 }}>Review submitted answers, initials, and signatures</summary>
                    <div style={{ padding: "8px 0" }}>Packet: {applicant.application.packetVersion} · Signed {fmtTime(applicant.application.signedAt)}</div>
                    <dl className="staff-record-details">{Object.entries(applicant.application.applicant || {}).map(([key, value]) => <React.Fragment key={key}><dt>{key.replace(/([A-Z])/g, " $1")}</dt><dd>{Array.isArray(value) ? value.join(", ") : String(value || "—")}</dd></React.Fragment>)}</dl>
                    <p><strong>Initials:</strong> {Object.entries(applicant.application.initials || {}).map(([key, value]) => `${key}: ${value}`).join(" · ")}</p>
                    <p><strong>Typed signatures:</strong> {Object.entries(applicant.application.signatures || {}).map(([key, value]) => `${key}: ${value}`).join(" · ")}</p>
                  </details>
                  <div className="two-col-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, width: "100%" }}>
                    <Field label="Confirmed room"><input value={finalTerms[applicant.id]?.room || applicant.room || ""} onChange={e => setTerm(applicant.id, "room", e.target.value)} style={input} /></Field>
                    <Field label="Confirmed bed"><input value={finalTerms[applicant.id]?.bed || applicant.bed || ""} onChange={e => setTerm(applicant.id, "bed", e.target.value)} style={input} /></Field>
                    <Field label="Confirmed monthly fee ($)"><input type="number" min="900" value={finalTerms[applicant.id]?.monthlyRate || applicant.monthlyRate || ""} onChange={e => setTerm(applicant.id, "monthlyRate", e.target.value)} style={input} /></Field>
                    <Field label="Intake month and year (historical record)"><input type="month" value={finalTerms[applicant.id]?.intakeMonth || ""} onChange={e => setTerm(applicant.id, "intakeMonth", e.target.value)} style={input} /></Field>
                    <Field label="Confirmed exact move-in date"><input type="date" value={finalTerms[applicant.id]?.programStartDate || ""} onChange={e => setTerm(applicant.id, "programStartDate", e.target.value)} style={input} /></Field>
                  </div>
                  <p style={{ fontSize: 12, color: theme.inkSoft, margin: 0 }}>Record the intake month and year for the historical record, then confirm the exact move-in date with the participant. The original submission and signatures stay recorded. Review the final fee, room, bed, and date with the participant before approval. This staff record does not replace the participant's original signature.</p>
                  <label style={{ display: "flex", gap: 8, alignItems: "flex-start", width: "100%", fontSize: 13 }}><input type="checkbox" checked={Boolean(finalTerms[applicant.id]?.reviewedWithParticipant)} onChange={e => setTerm(applicant.id, "reviewedWithParticipant", e.target.checked)} /> I reviewed the confirmed room, bed, monthly fee, and exact move-in date with the participant.</label>
                  <Field label="Authorized Ashrei representative"><input value={finalTerms[applicant.id]?.staffSignature || ""} onChange={e => setTerm(applicant.id, "staffSignature", e.target.value)} style={input} /></Field>
                </>}
              </div>
            ))}
          </div>
        )}
      </Panel>
      <Panel title="Recent intake decisions">
        {reviewed.length === 0 ? <EmptyState text="No applications have been reviewed yet." /> : (
          <div style={{ display: "grid", gap: 6 }}>
            {reviewed.map(applicant => <div key={applicant.id} style={{ ...listRow, gap: 10, flexWrap: "wrap" }}>
              <span>{applicant.name} · Room {applicant.room}, Bed {applicant.bed}</span>
              <Badge tone={applicant.approvalStatus === "approved" ? "accent" : "red"}>{applicant.approvalStatus}</Badge>
              {applicant.approvalStatus === "denied" && <div style={{ width: "100%" }}><Field label="Private denial comment (Owner only)"><textarea value={denialComments[applicant.id] ?? applicant.denialComment ?? ""} onChange={e => setDenialComment(applicant.id, e.target.value)} style={{ ...input, minHeight: 62, resize: "vertical" }} placeholder="Add a reason or note for the owner record." /></Field><button type="button" disabled={denialBusyId === applicant.id} onClick={() => saveDenialComment(applicant)} style={btnSecondary}>{denialBusyId === applicant.id ? "Saving…" : "Save comment"}</button></div>}
              {applicant.approvalStatus === "approved" && applicant.application && <>
                <span style={{ color: theme.inkSoft, fontSize: 12 }}>Email copy: {applicant.approvalCopyEmailStatus || "not sent"}</span>
                <button type="button" disabled={emailBusyId === applicant.id} onClick={() => sendCopy(applicant.id, data)} style={btnSecondary}>
                  {emailBusyId === applicant.id ? "Sending…" : applicant.approvalCopyEmailSentAt ? "Resend intake copy" : "Send intake copy"}
                </button>
              </>}
            </div>)}
          </div>
        )}
      </Panel>
    </div>
  );
}

function RequestsTab({ data, persist, addAudit, addNotification }) {
  const pending = data.requests.filter(r => r.status === "pending").sort((a, b) => a.createdAt - b.createdAt);
  const decided = data.requests.filter(r => r.status !== "pending").sort((a, b) => b.decidedAt - a.decidedAt).slice(0, 15);

  const decide = async (req, status) => {
    if (status === "approved" && req.departureAt && new Date(req.departureAt).getTime() < Date.now() + 86400000) {
      window.alert("Overnight stays must be approved at least 24 hours before departure. Please deny this request and ask for a later date.");
      return;
    }
    const next = JSON.parse(JSON.stringify(data));
    const r = next.requests.find(x => x.id === req.id);
    r.status = status;
    r.decidedAt = Date.now();
    r.decidedBy = next.settings.managerName;
    const tenant = next.tenants.find(t => t.id === req.tenantId);
    addAudit(next, next.settings.managerName, `overnight_${status}`, `${status} request for ${tenant?.name} (${req.requestedDate} → ${req.returnDate}).`);
    if (tenant?.phone) {
      addNotification(next, tenant.phone, "sms",
        status === "approved"
          ? `Your overnight request for ${req.requestedDate} is approved. You'll be tested upon return. (Simulated SMS.)`
          : `Your overnight request for ${req.requestedDate} was denied. Talk to your program coordinator for details. (Simulated SMS.)`);
    }
    await persist(next);
  };

  return (
    <div>
      <Panel title="Pending requests" subtitle="Only requests that already passed the eligibility check reach this queue.">
        {pending.length === 0 ? <EmptyState text="Nothing pending." /> : (
          <div style={{ display: "grid", gap: 10 }}>
            {pending.map(r => {
              const tenant = data.tenants.find(t => t.id === r.tenantId);
              return (
                <div key={r.id} style={{ ...listRow, alignItems: "flex-start", flexDirection: "column", gap: 8 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", width: "100%" }}>
                    <div>
                      <div style={{ fontWeight: 600 }}>{tenant?.name || "Unknown"}</div>
                      <div style={{ fontSize: 13, color: theme.inkSoft }}>{r.requestedDate} → {r.returnDate} · drug test required on return</div>
                      <div style={{ fontSize: 13, marginTop: 5 }}><strong>Stay:</strong> {r.destination || "Not recorded"} · {r.address || "Address not recorded"}</div>
                      <div style={{ fontSize: 13 }}><strong>With:</strong> {r.hostName || "Not recorded"} · {r.hostRelationship || "Relationship not recorded"}</div>
                      <div style={{ fontSize: 13 }}><strong>Reason:</strong> {r.reason || "Not recorded"}</div>
                    </div>
                    <div style={{ display: "flex", gap: 6 }}>
                      <button onClick={() => decide(r, "approved")} style={btnSmallPrimary}><Check size={14} /></button>
                      <button onClick={() => decide(r, "denied")} style={btnSmallDanger}><X size={14} /></button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Panel>
      <Panel title="Recent decisions">
        {decided.length === 0 ? <EmptyState text="No decisions yet." /> : (
          <div style={{ display: "grid", gap: 6 }}>
            {decided.map(r => {
              const tenant = data.tenants.find(t => t.id === r.tenantId);
              return (
                <div key={r.id} style={{ ...listRow, alignItems: "flex-start", flexDirection: "column", gap: 4 }}>
                  <span>{tenant?.name} — {r.requestedDate} → {r.returnDate}</span>
                  <span style={{ fontSize: 13 }}>Stay: {r.destination || "Not recorded"} · {r.address || "Address not recorded"}</span>
                  <span style={{ fontSize: 13 }}>With: {r.hostName || "Not recorded"} · {r.hostRelationship || "Relationship not recorded"}</span>
                  <span style={{ fontSize: 13 }}>Reason: {r.reason || "Not recorded"}</span>
                  <Badge tone={r.status === "approved" ? "accent" : "red"}>{r.status}</Badge>
                </div>
              );
            })}
          </div>
        )}
      </Panel>
    </div>
  );
}

function computeReport(data, sinceTs) {
  const checkins = data.checkins.filter(c => c.timestamp >= sinceTs);
  const ins = checkins.filter(c => c.type === "in");
  const late = ins.filter(c => !c.onTime);
  const requests = data.requests.filter(r => r.createdAt >= sinceTs);
  return {
    totalCheckins: checkins.length,
    onTimeRate: ins.length ? Math.round(((ins.length - late.length) / ins.length) * 100) : 100,
    lateCount: late.length,
    requestsSubmitted: requests.length,
    requestsApproved: requests.filter(r => r.status === "approved").length,
    requestsDenied: requests.filter(r => r.status === "denied").length,
    requestsPending: requests.filter(r => r.status === "pending").length,
  };
}

function ReportsTab({ data }) {
  const now = Date.now();
  const daily = computeReport(data, now - 1 * 86400000);
  const weekly = computeReport(data, now - 7 * 86400000);
  const monthly = computeReport(data, now - 30 * 86400000);

  const summaryText = (label, r) =>
    `${label}: ${r.totalCheckins} check-ins logged, ${r.onTimeRate}% on time (${r.lateCount} late). ` +
    `Overnight requests: ${r.requestsSubmitted} submitted, ${r.requestsApproved} approved, ${r.requestsDenied} denied, ${r.requestsPending} pending.`;

  const [copied, setCopied] = useState(false);
  const copyAll = () => {
    const text = [summaryText("Last 24 hours", daily), summaryText("Last 7 days", weekly), summaryText("Last 30 days", monthly)].join("\n\n");
    navigator.clipboard?.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div>
      <Panel title="Program activity charts" subtitle="Activity is grouped by the date recorded in your browser. The request chart covers the last 30 days.">
        <ReportCharts data={data} />
      </Panel>
      <Panel title="Reports for foundation leadership" subtitle="Pulled live from the check-in and request history.">
        <ReportBlock label="Daily" r={daily} />
        <ReportBlock label="Weekly" r={weekly} />
        <ReportBlock label="Monthly" r={monthly} />
        <button onClick={copyAll} style={{ ...btnSecondary, marginTop: 4 }}>
          {copied ? "Copied" : "Copy leadership summary"}
        </button>
      </Panel>
    </div>
  );
}

function ReportCharts({ data }) {
  const now = new Date();
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (6 - index));
    const key = date.toDateString();
    return { label: date.toLocaleDateString(undefined, { weekday: "short" }), checkins: data.checkins.filter(item => new Date(item.timestamp).toDateString() === key).length, requests: data.requests.filter(item => new Date(item.createdAt).toDateString() === key).length };
  });
  const scale = Math.max(1, ...days.flatMap(day => [day.checkins, day.requests]));
  const recent = data.requests.filter(item => item.createdAt >= Date.now() - 30 * 86400000);
  const outcomes = [
    { label: "Approved", count: recent.filter(item => item.status === "approved").length, color: theme.primary },
    { label: "Pending", count: recent.filter(item => item.status === "pending").length, color: theme.accent },
    { label: "Denied", count: recent.filter(item => item.status === "denied").length, color: theme.red },
  ];
  const outcomeScale = Math.max(1, ...outcomes.map(item => item.count));
  return <div className="report-charts">
    <div><h3>Last 7 days</h3><p className="chart-legend"><span className="chart-dot chart-checkin" /> Check-ins <span className="chart-dot chart-request" /> Overnight requests</p>
      <div className="chart-days">{days.map((day, index) => <div className="chart-day" key={index} aria-label={`${day.label}: ${day.checkins} check-ins, ${day.requests} overnight requests`}>
        <div className="chart-columns"><span style={{ height: `${Math.max(day.checkins ? 6 : 0, day.checkins / scale * 100)}%`, background: theme.primary }} /><span style={{ height: `${Math.max(day.requests ? 6 : 0, day.requests / scale * 100)}%`, background: theme.accent }} /></div>
        <strong>{day.label}</strong><small>{day.checkins} / {day.requests}</small>
      </div>)}</div>
    </div>
    <div><h3>Overnight request outcomes</h3><p className="chart-legend">Last 30 days · {recent.length} total</p>
      <div className="chart-outcomes">{outcomes.map(item => <div className="chart-outcome" key={item.label}>
        <span>{item.label}</span><div className="chart-track"><span style={{ width: `${item.count / outcomeScale * 100}%`, background: item.color }} /></div><strong>{item.count}</strong>
      </div>)}</div>
    </div>
  </div>;
}

function ReportBlock({ label, r }) {
  return (
    <div style={{ marginBottom: 16, paddingBottom: 16, borderBottom: `1px solid ${theme.border}` }}>
      <div style={{ fontWeight: 600, marginBottom: 8 }}>{label}</div>
      <div className="report-grid" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
        <MiniStat label="Check-ins" value={r.totalCheckins} />
        <MiniStat label="On-time rate" value={`${r.onTimeRate}%`} />
        <MiniStat label="Late" value={r.lateCount} />
        <MiniStat label="Requests" value={`${r.requestsApproved}/${r.requestsSubmitted}`} />
      </div>
    </div>
  );
}

function CommsTab({ data, persist, addAudit, addNotification }) {
  const sendWeeklyReminders = async () => {
    const next = JSON.parse(JSON.stringify(data));
    next.tenants.filter(t => t.active).forEach(t => {
      addNotification(next, t.phone || t.name, "sms", `Reminder: scheduled check-in this week, ${t.name}. Reply when you're in for the night. (Simulated SMS.)`);
    });
    addAudit(next, data.settings.managerName, "weekly_reminders_sent", `Sent to ${next.tenants.filter(t => t.active).length} participants.`);
    await persist(next);
  };

  const triggerRandomTests = async () => {
    const next = JSON.parse(JSON.stringify(data));
    const activeT = next.tenants.filter(t => t.active);
    const picked = activeT.filter(() => Math.random() < 0.4);
    (picked.length ? picked : activeT.slice(0, 1)).forEach(t => {
      addNotification(next, t.phone || t.name, "sms", `Random test notice for ${t.name}: report for testing today. (Simulated SMS.)`);
    });
    addAudit(next, data.settings.managerName, "random_test_triggered", `Notified ${picked.length || 1} participant(s).`);
    await persist(next);
  };

  return (
    <div>
      <Panel title="Send notifications">
        <p style={{ fontSize: 13, color: theme.inkSoft, marginBottom: 12 }}>
          These log exactly what would be texted. Connect Twilio on a real backend to actually send them — see the note below.
        </p>
        <div className="action-row" style={{ display: "flex", gap: 10 }}>
          <button onClick={sendWeeklyReminders} style={btnPrimary}><Send size={14} style={{ marginRight: 6, verticalAlign: -2 }} />Weekly check-in reminders</button>
          <button onClick={triggerRandomTests} style={btnSecondary}><Bell size={14} style={{ marginRight: 6, verticalAlign: -2 }} />Trigger random test round</button>
        </div>
      </Panel>
      <Panel title="Notification log">
        {data.notifications.length === 0 ? <EmptyState text="Nothing sent yet." /> : (
          <div style={{ display: "grid", gap: 6 }}>
            {data.notifications.slice(0, 30).map(n => (
              <div key={n.id} style={{ ...listRow, flexDirection: "column", alignItems: "flex-start", gap: 3 }}>
                <div style={{ fontSize: 12, color: theme.inkSoft }}>{fmtTime(n.timestamp)} · {n.channel.toUpperCase()} → {n.to}</div>
                <div style={{ fontSize: 13.5 }}>{n.message}</div>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}

function SettingsTab({ data, persist, addAudit }) {
  const [local, setLocal] = useState(data.settings);
  const [saved, setSaved] = useState(false);

  const save = async () => {
    const next = JSON.parse(JSON.stringify(data));
    next.settings = local;
    addAudit(next, local.managerName, "settings_updated", "Updated curfew or contact settings.");
    await persist(next);
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };

  return (
    <Panel title="Program settings">
      <div className="two-col-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 14 }}>
        <Field label="Program coordinator name">
          <input value={local.managerName} onChange={e => setLocal({ ...local, managerName: e.target.value })} style={input} />
        </Field>
        <Field label="Program coordinator phone">
          <input value={local.managerPhone} onChange={e => setLocal({ ...local, managerPhone: e.target.value })} style={input} placeholder="(555) 555-1212" />
        </Field>
      </div>
      <Field label="House Manager access code">
        <input type="password" value={local.houseManagerAccessCode || ""} onChange={e => setLocal({ ...local, houseManagerAccessCode: e.target.value })} style={input} placeholder="Create a private code to share with the House Manager" />
      </Field>
      <p style={{ fontSize: 12, color: theme.inkSoft, marginTop: -6, marginBottom: 14 }}>The House Manager uses this code at the private reporting link. Change it any time access needs to be removed.</p>
      <div style={{ fontSize: 12.5, fontWeight: 600, color: theme.inkSoft, marginBottom: 8 }}>COMMUNITY HOURS</div>
      <div className="curfew-grid" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 10, marginBottom: 16 }}>
        {DAY_NAMES.map((d, i) => (
          <Field key={i} label={d}>
            <input type="time" value={local.curfews[i]} onChange={e => setLocal({ ...local, curfews: { ...local.curfews, [i]: e.target.value } })} style={input} />
          </Field>
        ))}
      </div>
      <button onClick={save} style={btnPrimary}>{saved ? "Saved" : "Save settings"}</button>
    </Panel>
  );
}

/* ---------------- SHARED UI PIECES ---------------- */

function Panel({ title, subtitle, children }) {
  return (
    <div style={{ background: theme.card, border: `1px solid ${theme.border}`, borderRadius: 12, padding: "1.3rem 1.4rem", marginBottom: 16 }}>
      {title && <div style={{ fontFamily: "'Fraunces', serif", fontWeight: 600, fontSize: 17, marginBottom: subtitle ? 3 : 12 }}>{title}</div>}
      {subtitle && <div style={{ fontSize: 13, color: theme.inkSoft, marginBottom: 14 }}>{subtitle}</div>}
      {children}
    </div>
  );
}

function Field({ label, children }) {
  return (
    <div style={{ marginBottom: 12 }}>
      <label style={{ display: "block", fontSize: 12.5, fontWeight: 600, color: theme.inkSoft, marginBottom: 5 }}>{label}</label>
      {children}
    </div>
  );
}

function CheckField({ label, checked, onChange }) {
  return (
    <label style={{ display: "flex", alignItems: "flex-start", gap: 9, fontSize: 13.5, marginBottom: 10, cursor: "pointer" }}>
      <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} style={{ marginTop: 2 }} />
      <span>{label}</span>
    </label>
  );
}

function Badge({ tone, children }) {
  const map = {
    accent: { bg: theme.accentSoft, c: "#4C5D3E" },
    amber: { bg: theme.amberSoft, c: theme.amber },
    red: { bg: theme.redSoft, c: theme.red },
  };
  const t = map[tone] || map.accent;
  return <span style={{ background: t.bg, color: t.c, fontSize: 11.5, fontWeight: 600, padding: "2px 8px", borderRadius: 20 }}>{children}</span>;
}

function StatCard({ label, value, tone }) {
  const color = tone === "amber" ? theme.amber : theme.primary;
  return (
    <div style={{ background: theme.card, border: `1px solid ${theme.border}`, borderRadius: 12, padding: "0.9rem 1rem" }}>
      <div style={{ fontSize: 24, fontWeight: 600, color, fontFamily: "'Fraunces', serif" }}>{value}</div>
      <div style={{ fontSize: 12.5, color: theme.inkSoft }}>{label}</div>
    </div>
  );
}

function MiniStat({ label, value }) {
  return (
    <div>
      <div style={{ fontSize: 17, fontWeight: 600 }}>{value}</div>
      <div style={{ fontSize: 11.5, color: theme.inkSoft }}>{label}</div>
    </div>
  );
}

function EmptyState({ text }) {
  return <div style={{ fontSize: 13.5, color: theme.inkSoft, padding: "0.6rem 0" }}>{text}</div>;
}

const input = {
  width: "100%", padding: "0.55rem 0.7rem", borderRadius: 8, border: `1px solid ${theme.border}`,
  fontSize: 14, fontFamily: "inherit", background: "#fff", color: theme.ink, boxSizing: "border-box",
};
const listRow = {
  display: "flex", justifyContent: "space-between", alignItems: "center",
  padding: "0.55rem 0.7rem", borderRadius: 8, background: theme.bg, fontSize: 14,
};
const btnBase = {
  padding: "0.55rem 1rem", borderRadius: 8, border: "none", fontSize: 13.5, fontWeight: 600, cursor: "pointer",
};
const btnPrimary = { ...btnBase, background: theme.primary, color: "#fff" };
const btnSecondary = { ...btnBase, background: theme.primarySoft, color: theme.primary };
const btnDisabled = { ...btnBase, background: theme.border, color: theme.inkSoft, cursor: "not-allowed" };
const btnSmallPrimary = { ...btnBase, background: theme.accent, color: "#fff", padding: "0.4rem 0.6rem" };
const btnSmallDanger = { ...btnBase, background: theme.redSoft, color: theme.red, padding: "0.4rem 0.6rem" };
const tabActive = { ...btnBase, background: theme.primary, color: "#fff", padding: "0.4rem 0.8rem" };
const tabInactive = { ...btnBase, background: "transparent", color: theme.inkSoft, padding: "0.4rem 0.8rem", border: `1px solid ${theme.border}` };
