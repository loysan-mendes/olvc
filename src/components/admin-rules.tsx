"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Check, LoaderCircle, Plus, Save, Send, Trash2 } from "lucide-react";

type Version = { version: number; published_at: string };
export function AdminRules() {
  const [rules, setRules] = useState<string[]>([]);
  const [versions, setVersions] = useState<Version[]>([]);
  const [version, setVersion] = useState(1);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function load() {
    try {
      const response = await fetch("/api/admin/rules", { cache: "no-store" }); const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Event rules could not be loaded.");
      setRules(result.rules.map((item: { rule_text: string }) => item.rule_text)); setVersion(result.rules_version); setVersions(result.versions);
    } catch (e) { setError(e instanceof Error ? e.message : "Event rules could not be loaded."); }
    finally { setLoading(false); }
  }
  useEffect(() => { const timer = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(timer); }, []);
  function move(index: number, step: -1 | 1) {
    const next = [...rules]; const target = index + step;
    if (target < 0 || target >= rules.length) return;
    [next[index], next[target]] = [next[target], next[index]]; setRules(next);
  }
  async function save(publish: boolean) {
    const trimmed = rules.map((rule) => rule.trim());
    if (trimmed.length === 0) { setError("Keep at least one event rule."); setNotice(""); return; }
    const badIndex = trimmed.findIndex((rule) => rule.length < 3 || rule.length > 500);
    if (badIndex !== -1) { setError(`Rule ${badIndex + 1} must be between 3 and 500 characters.`); setNotice(""); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/admin/rules", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rules: trimmed, publish }) });
      const result = await response.json(); if (!response.ok) throw new Error(result.error || "Event rules could not be saved.");
      if (publish) setVersion(result.rules_version);
      setNotice(publish ? `Rules published as version ${result.rules_version}. New registrations will accept this version.` : "Draft rules saved. Attendees still see the published version.");
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Event rules could not be saved."); }
    finally { setBusy(false); }
  }

  if (loading) return <div className="dashboard-loading"><LoaderCircle className="spin" /> Loading event rules…</div>;
  return <div className="rules-management"><div className="settings-toolbar"><div className="registration-toggle-card"><span className="toggle-indicator"><i /></span><span><strong>Published version {version}</strong><small>Previously accepted versions are kept with each registration.</small></span></div><div className="toolbar-actions"><button type="button" className="btn btn-outline" disabled={busy} onClick={() => void save(false)}><Save size={16} /> Save draft</button><button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save(true)}>{busy ? <LoaderCircle size={16} className="spin" /> : <Send size={16} />} Publish changes</button></div></div>
    {error && <div className="admin-error" role="alert">{error}</div>}{notice && <div className="settings-notice" role="status">{notice}</div>}
    <section className="settings-section card"><div className="settings-section-head"><span className="settings-section-number">RULES</span><div><h2 className="serif">Attendee guidance</h2><p>Reorder, edit, add or remove rules. Publishing creates an immutable version for new registrations.</p></div></div><div className="rule-editor-list">{rules.map((rule, index) => <div className="rule-editor-row" key={index}><span className="rule-order">{index + 1}</span><textarea className="field textarea" rows={2} maxLength={500} value={rule} onChange={(e) => setRules(rules.map((value, i) => i === index ? e.target.value : value))} aria-label={`Rule ${index + 1}`} /><button className="icon-button" type="button" aria-label="Move up" onClick={() => move(index, -1)} disabled={index === 0}><ArrowUp size={16} /></button><button className="icon-button" type="button" aria-label="Move down" onClick={() => move(index, 1)} disabled={index === rules.length - 1}><ArrowDown size={16} /></button><button className="icon-button danger-action" type="button" aria-label="Delete rule" onClick={() => setRules(rules.filter((_, i) => i !== index))}><Trash2 size={16} /></button></div>)}</div><button className="btn btn-outline" type="button" disabled={rules.length >= 40} onClick={() => setRules([...rules, ""])}><Plus size={16} /> Add rule</button></section>
    <section className="settings-section card"><div className="settings-section-head"><span className="settings-section-number">HISTORY</span><div><h2 className="serif">Published versions</h2><p>Each registration records the version accepted at the time of sign-up.</p></div></div><ul className="rule-version-list">{versions.map((item) => <li key={item.version}><span>Version {item.version}{item.version === version ? " · current" : ""}</span><time>{new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(item.published_at))}</time>{item.version === version && <Check size={16} />}</li>)}</ul></section>
  </div>;
}
