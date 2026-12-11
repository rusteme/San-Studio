"use client";

import { useState } from "react";
import { MessageSquare, Plus, Send } from "lucide-react";
import { formatKzt } from "@/lib/timezone";

export interface CrmLeadRecord {
  id: string;
  customer_id: string | null;
  full_name: string;
  phone: string;
  stage: string;
  source: string;
  estimated_value_kzt: number;
}

export interface CrmNoteRecord {
  id: string;
  lead_id: string | null;
  customer_id: string | null;
  author_name: string | null;
  note: string;
  created_at: string;
}

const STAGES = [
  { id: "new_lead", label: "New Lead" },
  { id: "contacted", label: "Contacted" },
  { id: "consultation", label: "Consultation" },
  { id: "booking_confirmed", label: "Booking Confirmed" },
  { id: "completed", label: "Completed" },
  { id: "returning_customer", label: "Returning" },
  { id: "lost", label: "Lost" },
];

export function CrmBoard({
  leads,
  notes,
  onReload,
}: {
  leads: CrmLeadRecord[];
  notes: CrmNoteRecord[];
  onReload: () => Promise<void>;
}) {
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("+7 ");
  const [newVal, setNewVal] = useState("15000");
  const [selectedLead, setSelectedLead] = useState<CrmLeadRecord | null>(null);
  const [noteText, setNoteText] = useState("");
  const [rcMsg, setRcMsg] = useState<string | null>(null);

  async function createLead(e: React.FormEvent) {
    e.preventDefault();
    await fetch("/api/admin/crud", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        module: "crm",
        action: "crm.create_lead",
        fullName: newName,
        phone: newPhone,
        estimatedValueKzt: Number(newVal || 0),
      }),
    });
    setNewName("");
    setNewPhone("+7 ");
    await onReload();
  }

  async function moveStage(leadId: string, stage: string) {
    await fetch("/api/admin/crud", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ module: "crm", action: "crm.move_stage", id: leadId, stage }),
    });
    await onReload();
  }

  async function addNote(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedLead || !noteText.trim()) return;
    await fetch("/api/admin/crud", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        module: "crm",
        action: "crm.add_note",
        leadId: selectedLead.id,
        customerId: selectedLead.customer_id,
        note: noteText,
      }),
    });
    setNoteText("");
    await onReload();
  }

  async function syncRocketChat(leadId: string) {
    setRcMsg(null);
    const res = await fetch("/api/admin/crud", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ module: "crm", action: "crm.sync_rocketchat", leadId }),
    });
    const j = await res.json();
    setRcMsg(j.message || j.status);
  }

  return (
    <div className="space-y-5">
      {/* Add Lead Form */}
      <form onSubmit={createLead} className="flex flex-wrap items-end gap-3 rounded-2xl border border-[#E8D9CA] bg-white p-4">
        <div>
          <label className="block text-[10px] font-semibold uppercase text-[#A99B89]">Лид аты-жөні</label>
          <input
            required
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Дана Серік"
            className="mt-1 rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-1.5 text-xs"
          />
        </div>
        <div>
          <label className="block text-[10px] font-semibold uppercase text-[#A99B89]">Телефон</label>
          <input
            required
            value={newPhone}
            onChange={(e) => setNewPhone(e.target.value)}
            className="mt-1 rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-1.5 text-xs"
          />
        </div>
        <div>
          <label className="block text-[10px] font-semibold uppercase text-[#A99B89]">Сома (₸)</label>
          <input
            type="number"
            value={newVal}
            onChange={(e) => setNewVal(e.target.value)}
            className="mt-1 w-28 rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-1.5 text-xs"
          />
        </div>
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 rounded-full bg-[#292522] px-4 py-2 text-xs font-semibold text-[#FAF7F2]"
        >
          <Plus className="h-3.5 w-3.5" /> Лид қосу
        </button>
        {rcMsg && <span className="ml-auto rounded-full bg-[#E8D9CA] px-3 py-1 text-xs font-medium">{rcMsg}</span>}
      </form>

      {/* 7-Stage Kanban Board */}
      <div className="flex gap-3 overflow-x-auto pb-3">
        {STAGES.map((st) => {
          const cards = leads.filter((l) => l.stage === st.id);
          return (
            <div key={st.id} className="min-w-[230px] flex-1 rounded-2xl border border-[#E8D9CA] bg-[#FAF7F2] p-3">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-xs font-bold text-[#292522]">{st.label}</span>
                <span className="rounded-full bg-[#E8D9CA] px-2 py-0.5 text-[10px] font-bold">{cards.length}</span>
              </div>
              <div className="space-y-2.5">
                {cards.map((lead) => (
                  <div key={lead.id} className="rounded-xl border border-[#E8D9CA] bg-white p-3 text-xs shadow-sm">
                    <button
                      type="button"
                      onClick={() => setSelectedLead(lead)}
                      className="text-left font-bold text-[#292522] hover:text-[#C69C88]"
                    >
                      {lead.full_name}
                    </button>
                    <p className="text-[11px] text-[#A99B89]">{lead.phone}</p>
                    <p className="mt-1 tabular-nums font-semibold">{formatKzt(lead.estimated_value_kzt)}</p>
                    <div className="mt-2 flex items-center justify-between gap-1">
                      <select
                        value={lead.stage}
                        onChange={(e) => moveStage(lead.id, e.target.value)}
                        className="rounded-lg border border-[#E8D9CA] bg-[#FAF7F2] px-1.5 py-1 text-[10px]"
                      >
                        {STAGES.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => syncRocketChat(lead.id)}
                        title="Sync to RocketChat CRM"
                        className="rounded-lg bg-[#E8D9CA]/60 p-1.5 hover:bg-[#C69C88]"
                      >
                        <Send className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* Selected Lead Notes Drawer */}
      {selectedLead && (
        <div className="rounded-2xl border border-[#C69C88] bg-white p-5">
          <div className="flex items-center justify-between">
            <h4 className="flex items-center gap-2 text-sm font-bold">
              <MessageSquare className="h-4 w-4 text-[#C69C88]" />
              Менеджер жазбалары: {selectedLead.full_name} ({selectedLead.phone})
            </h4>
            <button type="button" onClick={() => setSelectedLead(null)} className="text-xs text-[#A99B89]">
              Жабу
            </button>
          </div>
          <div className="mt-3 space-y-2 text-xs">
            {notes
              .filter((n) => n.lead_id === selectedLead.id || (selectedLead.customer_id && n.customer_id === selectedLead.customer_id))
              .map((n) => (
                <div key={n.id} className="rounded-xl bg-[#FAF7F2] p-2.5">
                  <span className="font-semibold">{n.author_name || "Manager"}: </span>
                  <span>{n.note}</span>
                </div>
              ))}
          </div>
          <form onSubmit={addNote} className="mt-3 flex gap-2">
            <input
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder="Жаңа жазба қосу..."
              className="flex-1 rounded-xl border border-[#A99B89]/40 bg-[#FAF7F2] px-3 py-2 text-xs"
            />
            <button type="submit" className="rounded-full bg-[#292522] px-4 py-2 text-xs font-semibold text-[#FAF7F2]">
              Сақтау
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
