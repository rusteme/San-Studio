"use client";

import { useState } from "react";
import { MessageCircle, Send, Sparkles, X } from "lucide-react";
import type { Locale } from "@/lib/i18n";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  waHandoff?: string;
}

export function AiConsultantWidget({ locale, aiConfigured }: { locale: Locale; aiConfigured: boolean }) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: "assistant",
      content:
        locale === "kk"
          ? "Сәлеметсіз бе! Мен SÄN Studio AI кеңесшісімін. Бағалар, дайындық ережелері және бүгінгі бос уақыттар бойынша көмектесемін."
          : "Здравствуйте! Я AI-консультант SÄN Studio. Подскажу цены, правила подготовки и свободные окна на сегодня.",
    },
  ]);

  async function sendPrompt(text?: string) {
    const query = (text ?? input).trim();
    if (!query || loading) return;
    if (!text) setInput("");

    const nextMessages: ChatMessage[] = [...messages, { role: "user", content: query }];
    setMessages(nextMessages);
    setLoading(true);

    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          locale,
          messages: nextMessages.map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const data = await res.json();
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: data.reply || data.error || "Қате орын алды",
          waHandoff: data.waHandoff,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: locale === "kk" ? "Желі байланысы үзілді." : "Ошибка соединения.",
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="AI Consultant"
        className="fixed bottom-20 right-4 z-40 inline-flex items-center gap-2 rounded-full bg-[#292522] px-4 py-3 text-xs font-semibold text-[#FAF7F2] shadow-xl ring-1 ring-[#C69C88]/50 transition hover:scale-105 hover:bg-[#C69C88] hover:text-[#292522] md:bottom-6 md:right-6"
      >
        <Sparkles className="h-4 w-4 text-[#C69C88]" />
        <span>{locale === "kk" ? "AI Кеңесші" : "AI Консультант"}</span>
      </button>

      {open && (
        <div className="fixed bottom-20 right-4 z-50 flex h-[480px] w-[calc(100vw-2rem)] max-w-sm flex-col overflow-hidden rounded-3xl border border-[#A99B89]/40 bg-[#FAF7F2] shadow-2xl md:bottom-6 md:right-6">
          <div className="flex items-center justify-between bg-[#292522] px-5 py-3.5 text-[#FAF7F2]">
            <div>
              <p className="text-sm font-semibold">SÄN AI Consultant</p>
              <p className="text-[11px] text-[#E8D9CA]/80">
                {aiConfigured ? "OpenAI · KK / RU" : "Catalog Mode (OpenAI Not Configured)"}
              </p>
            </div>
            <button type="button" onClick={() => setOpen(false)} className="rounded-full p-1 hover:bg-white/10">
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto p-4 text-xs leading-relaxed">
            {messages.map((m, idx) => (
              <div key={idx} className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}>
                <div
                  className={`max-w-[85%] whitespace-pre-line rounded-2xl px-3.5 py-2.5 ${
                    m.role === "user" ? "bg-[#292522] text-[#FAF7F2]" : "border border-[#E8D9CA] bg-white text-[#292522]"
                  }`}
                >
                  {m.content}
                </div>
                {m.waHandoff && (
                  <a
                    href={m.waHandoff}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-[#E8D9CA] px-3 py-1 text-[11px] font-semibold text-[#292522] hover:bg-[#C69C88]"
                  >
                    <MessageCircle className="h-3 w-3" />
                    {locale === "kk" ? "Маманға WhatsApp арқылы жазу" : "Написать специалисту в WhatsApp"}
                  </a>
                )}
              </div>
            ))}
            {loading && <p className="text-[11px] text-[#A99B89]">...</p>}
          </div>

          <div className="border-t border-[#E8D9CA] bg-white p-3">
            <div className="mb-2 flex flex-wrap gap-1.5">
              {(locale === "kk"
                ? ["Бағалар қандай?", "Бүгін бос уақыт бар ма?"]
                : ["Какие цены?", "Есть свободные окна сегодня?"]
              ).map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => sendPrompt(q)}
                  className="rounded-full bg-[#FAF7F2] px-2.5 py-1 text-[11px] text-[#292522] ring-1 ring-[#A99B89]/30 hover:bg-[#E8D9CA]/60"
                >
                  {q}
                </button>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendPrompt();
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={locale === "kk" ? "Сұрағыңызды жазыңыз..." : "Задайте вопрос..."}
                className="flex-1 rounded-full border border-[#A99B89]/40 bg-[#FAF7F2] px-3.5 py-2 text-xs focus:border-[#292522] focus:outline-none"
              />
              <button
                type="submit"
                disabled={loading}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#292522] text-[#FAF7F2] hover:bg-[#C69C88] hover:text-[#292522]"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
