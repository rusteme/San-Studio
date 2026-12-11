"use client";

import { useState } from "react";
import { ArrowDown, Play, Plus, Save, Trash2, Zap } from "lucide-react";
import type { AutomationBlockType, WorkflowNode } from "@/lib/automation/engine";

export interface WorkflowRecord {
  id: string;
  name: string;
  trigger_event: string;
  nodes_json: string;
  is_active: number;
}

export interface JobRecord {
  id: string;
  workflow_name: string;
  idempotency_key: string;
  status: string;
  attempts: number;
  last_error: string | null;
  created_at: string;
}

const BLOCK_TYPES: Array<{ type: AutomationBlockType; label: string; color: string }> = [
  { type: "trigger", label: "Trigger", color: "bg-amber-100 border-amber-400 text-amber-900" },
  { type: "condition", label: "Condition", color: "bg-indigo-100 border-indigo-400 text-indigo-900" },
  { type: "send_message", label: "Send Message", color: "bg-emerald-100 border-emerald-400 text-emerald-900" },
  { type: "delay", label: "Delay", color: "bg-slate-100 border-slate-400 text-slate-900" },
  { type: "add_tag", label: "Add Tag", color: "bg-purple-100 border-purple-400 text-purple-900" },
  { type: "remove_tag", label: "Remove Tag", color: "bg-pink-100 border-pink-400 text-pink-900" },
  { type: "change_status", label: "Change Status", color: "bg-sky-100 border-sky-400 text-sky-900" },
  { type: "create_appointment", label: "Create Appointment", color: "bg-teal-100 border-teal-400 text-teal-900" },
  { type: "notify_admin", label: "Notify Admin", color: "bg-orange-100 border-orange-400 text-orange-900" },
  { type: "webhook", label: "Webhook", color: "bg-cyan-100 border-cyan-400 text-cyan-900" },
  { type: "stop", label: "Stop", color: "bg-rose-100 border-rose-400 text-rose-900" },
];

export function AutomationBuilder({
  workflows,
  jobs,
  onReload,
}: {
  workflows: WorkflowRecord[];
  jobs: JobRecord[];
  onReload: () => Promise<void>;
}) {
  const [selectedId, setSelectedId] = useState<string>(workflows[0]?.id || "");
  const activeWf = workflows.find((w) => w.id === selectedId);

  const [name, setName] = useState<string>(activeWf?.name || "Жаңа сценарий");
  const [triggerEvent, setTriggerEvent] = useState<string>(activeWf?.trigger_event || "appointment.created");
  const [isActive, setIsActive] = useState<boolean>(Boolean(activeWf?.is_active));
  const [nodes, setNodes] = useState<WorkflowNode[]>(() => {
    try {
      return activeWf ? JSON.parse(activeWf.nodes_json || "[]") : [];
    } catch {
      return [];
    }
  });
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  function selectWorkflow(wf: WorkflowRecord) {
    setSelectedId(wf.id);
    setName(wf.name);
    setTriggerEvent(wf.trigger_event);
    setIsActive(Boolean(wf.is_active));
    try {
      setNodes(JSON.parse(wf.nodes_json || "[]"));
    } catch {
      setNodes([]);
    }
  }

  function createNewFlow() {
    setSelectedId("");
    setName("Жаңа автоматизация сценарийі");
    setTriggerEvent("appointment.created");
    setIsActive(true);
    setNodes([
      { id: `n-${Date.now()}`, type: "trigger", label: "Trigger: Appointment Created", config: { event: "appointment.created" } },
      { id: `n-${Date.now() + 1}`, type: "send_message", label: "Send WhatsApp Message", config: { template: "Сәлем, {{name}}!" } },
      { id: `n-${Date.now() + 2}`, type: "stop", label: "Stop", config: {} },
    ]);
  }

  function addNode(type: AutomationBlockType) {
    setNodes((prev) => [
      ...prev,
      {
        id: `n-${Date.now()}-${prev.length}`,
        type,
        label: BLOCK_TYPES.find((b) => b.type === type)?.label || type,
        config: type === "delay" ? { hours: 1 } : type === "send_message" ? { template: "Сәлем, {{name}}!" } : {},
      },
    ]);
  }

  async function saveWorkflow() {
    setStatusMsg(null);
    const res = await fetch("/api/admin/crud", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        module: "automation",
        action: "automation.save",
        id: selectedId || undefined,
        name,
        triggerEvent,
        nodes,
        isActive,
      }),
    });
    const j = await res.json();
    if (res.ok) {
      setStatusMsg("Сақталды / Сохранено");
      if (j.id) setSelectedId(j.id);
      await onReload();
    } else {
      setStatusMsg(j.error || "Қате");
    }
  }

  async function testWorkflow() {
    if (!selectedId) {
      setStatusMsg("Алдымен сценарийді сақтаңыз");
      return;
    }
    const res = await fetch("/api/admin/crud", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ module: "automation", action: "automation.test", id: selectedId }),
    });
    const j = await res.json();
    setStatusMsg(`Тест орындалды: processed=${j.processed}, failed=${j.failed}`);
    await onReload();
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Workflows List & Block Palette */}
        <div className="space-y-4 lg:col-span-4">
          <div className="rounded-2xl border border-[#E8D9CA] bg-white p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">Сценарийлер ({workflows.length})</h3>
              <button
                type="button"
                onClick={createNewFlow}
                className="inline-flex items-center gap-1 rounded-full bg-[#292522] px-3 py-1 text-[11px] font-semibold text-[#FAF7F2]"
              >
                <Plus className="h-3 w-3" /> Жаңа
              </button>
            </div>
            <div className="mt-3 space-y-2">
              {workflows.map((wf) => (
                <button
                  key={wf.id}
                  type="button"
                  onClick={() => selectWorkflow(wf)}
                  className={`w-full rounded-xl border p-3 text-left text-xs transition ${
                    selectedId === wf.id ? "border-[#292522] bg-[#E8D9CA]/60" : "border-[#E8D9CA] bg-[#FAF7F2]"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">{wf.name}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] ${wf.is_active ? "bg-emerald-100 text-emerald-800" : "bg-stone-200"}`}>
                      {wf.is_active ? "ON" : "OFF"}
                    </span>
                  </div>
                  <p className="mt-1 font-mono text-[10px] text-[#A99B89]">{wf.trigger_event}</p>
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-[#E8D9CA] bg-white p-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#A99B89]">Блок қосу (ManyChat-style)</h3>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {BLOCK_TYPES.map((b) => (
                <button
                  key={b.type}
                  type="button"
                  onClick={() => addNode(b.type)}
                  className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold ${b.color}`}
                >
                  + {b.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Visual Flow Canvas */}
        <div className="rounded-2xl border border-[#E8D9CA] bg-white p-5 lg:col-span-8">
          <div className="flex flex-wrap items-center gap-3 border-b border-[#E8D9CA] pb-4">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="flex-1 rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2 text-sm font-semibold"
            />
            <select
              value={triggerEvent}
              onChange={(e) => setTriggerEvent(e.target.value)}
              className="rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2 text-xs"
            >
              <option value="appointment.created">appointment.created</option>
              <option value="appointment.completed">appointment.completed</option>
              <option value="appointment.cancelled">appointment.cancelled</option>
              <option value="crm.lead_created">crm.lead_created</option>
            </select>
            <label className="flex items-center gap-1.5 text-xs font-medium">
              <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
              Белсенді
            </label>
          </div>

          {/* Node Stack Canvas */}
          <div className="my-5 flex flex-col items-center space-y-2 rounded-2xl bg-[#FAF7F2] p-5">
            {nodes.map((node, idx) => {
              const meta = BLOCK_TYPES.find((b) => b.type === node.type) || BLOCK_TYPES[0];
              return (
                <div key={node.id} className="flex w-full max-w-md flex-col items-center">
                  <div className={`w-full rounded-2xl border-2 bg-white p-3.5 shadow-sm ${meta.color}`}>
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase">
                        <Zap className="h-3.5 w-3.5" /> {node.type}
                      </span>
                      <button
                        type="button"
                        onClick={() => setNodes((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-rose-700 hover:opacity-75"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <input
                      value={node.label}
                      onChange={(e) => {
                        const val = e.target.value;
                        setNodes((prev) => prev.map((n, i) => (i === idx ? { ...n, label: val } : n)));
                      }}
                      className="mt-1.5 w-full rounded-lg bg-white/80 px-2.5 py-1 text-xs font-semibold text-[#292522]"
                    />
                    {(node.type === "send_message" || node.type === "notify_admin") && (
                      <input
                        value={String(node.config.template || "")}
                        onChange={(e) => {
                          const val = e.target.value;
                          setNodes((prev) =>
                            prev.map((n, i) => (i === idx ? { ...n, config: { ...n.config, template: val } } : n))
                          );
                        }}
                        placeholder="Template ({{name}}, {{code}}, {{time}})"
                        className="mt-1.5 w-full rounded-lg bg-white/80 px-2.5 py-1 text-[11px] text-[#292522]"
                      />
                    )}
                    {node.type === "add_tag" && (
                      <input
                        value={String(node.config.tag || "")}
                        onChange={(e) => {
                          const val = e.target.value;
                          setNodes((prev) =>
                            prev.map((n, i) => (i === idx ? { ...n, config: { ...n.config, tag: val } } : n))
                          );
                        }}
                        placeholder="Tag name"
                        className="mt-1.5 w-full rounded-lg bg-white/80 px-2.5 py-1 text-[11px] text-[#292522]"
                      />
                    )}
                  </div>
                  {idx < nodes.length - 1 && <ArrowDown className="my-1 h-4 w-4 text-[#A99B89]" />}
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            {statusMsg && <span className="text-xs font-semibold text-[#C69C88]">{statusMsg}</span>}
            <div className="ml-auto flex gap-2">
              <button
                type="button"
                onClick={testWorkflow}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#292522] px-4 py-2 text-xs font-semibold"
              >
                <Play className="h-3.5 w-3.5" /> Тест іске қосу
              </button>
              <button
                type="button"
                onClick={saveWorkflow}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#292522] px-5 py-2 text-xs font-semibold text-[#FAF7F2]"
              >
                <Save className="h-3.5 w-3.5" /> Сақтау
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Automation Job Queue & Error Log */}
      <div className="rounded-2xl border border-[#E8D9CA] bg-white p-5">
        <h3 className="text-sm font-bold">Кезек және орындалу журналы (Idempotency Queue)</h3>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E8D9CA] text-[#A99B89]">
              <tr>
                <th className="py-2">Workflow</th>
                <th className="py-2">Idempotency Key</th>
                <th className="py-2">Status</th>
                <th className="py-2">Attempts</th>
                <th className="py-2">Error</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((j) => (
                <tr key={j.id} className="border-b border-[#E8D9CA]/40">
                  <td className="py-2 font-medium">{j.workflow_name}</td>
                  <td className="py-2 font-mono text-[10px] text-[#A99B89]">{j.idempotency_key}</td>
                  <td className="py-2 font-semibold">{j.status}</td>
                  <td className="py-2 tabular-nums">{j.attempts}</td>
                  <td className="py-2 text-rose-700">{j.last_error || "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
