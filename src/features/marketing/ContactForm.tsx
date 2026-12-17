import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Send, Check } from "lucide-react";
import { ApiError, api } from "@/lib/api-client";
import { CONTACT } from "./content";
import { isDemo } from "@/lib/demo-mode";
import { loadDemoData } from "@/lib/demo-load";
import { Button } from "@/components/ui/button";
import { Input, Textarea, Label } from "@/components/ui/input";
import { Select } from "@/components/ui/Select";
import { useAuth } from "@/providers/AuthProvider";
import { toUserError } from "@/lib/user-error";
import { openTicket, publicContactBody, TICKET_CATEGORIES } from "@/features/tickets/api";
import { cleanName, cleanText } from "@/lib/input-safety";
import { useProjects } from "@/features/work/queries";
import { taskTitle } from "@/lib/task-title";

function SignedInProjectPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (nextId: string, nextTitle?: string) => void;
}) {
  const active = useProjects("active");
  const closed = useProjects("closed");
  const projects = [...(active.data ?? []), ...(closed.data ?? [])];
  if (projects.length === 0) return null;
  const options = [
    { value: "", label: "No specific project" },
    ...projects.map((p) => ({
      value: p.projectId,
      label: `${taskTitle(p)} (${p.id.slice(0, 8)})`,
    })),
  ];
  return (
    <div className="space-y-2">
      <Label htmlFor="contact-project">Related project (optional)</Label>
      <Select
        id="contact-project"
        value={value}
        onChange={(nextId) => {
          const match = projects.find((p) => p.projectId === nextId);
          onChange(nextId, match ? taskTitle(match) : undefined);
        }}
        options={options}
        className="h-auto w-full justify-between rounded-xl border border-line-card bg-surface px-4 py-[11px] text-sm font-medium shadow-soft-sm"
      />
    </div>
  );
}

/**
 * Signed-in doers open an account-linked support ticket via `/api/v1/tickets`.
 * Signed-out visitors submit to `POST /api/v1/public/contact`.
 */
export function ContactForm() {
  const { session, user } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [category, setCategory] = useState<string>(TICKET_CATEGORIES[0].id);
  const [projectId, setProjectId] = useState("");
  const [projectTitle, setProjectTitle] = useState<string | undefined>(undefined);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [sentPublic, setSentPublic] = useState(false);
  // Honeypot: bots get a fake success with no network call.
  const [website, setWebsite] = useState("");

  const ticket = useMutation({
    mutationFn: () =>
      openTicket({
        subject,
        category,
        body: message,
        projectId: projectId || undefined,
        projectTitle,
      }),
    onSuccess: (ticketId) => {
      toast.success("Ticket opened. You can follow it in support.");
      navigate(ticketId ? `/tickets/${ticketId}` : "/tickets");
    },
    onError: (error: Error) => toast.error(toUserError(error, "Could not open the ticket. Try again.")),
  });

  const publicContact = useMutation({
    mutationFn: async () => {
      if (isDemo()) {
        const { demoRespond } = await loadDemoData();
        await demoRespond(() => null);
        return;
      }
      try {
        await api.post("/public/contact", publicContactBody({ name, email, category, subject, message, website }), {
          skipAuth: true,
          skipRefresh: true,
        });
      } catch (cause) {
        if (cause instanceof ApiError && (cause.status === 404 || cause.status === 501)) {
          throw new Error(`The contact form is not available yet. Please email ${CONTACT.email}.`);
        }
        throw cause;
      }
    },
    onSuccess: () => {
      setSentPublic(true);
      setSubject("");
      setMessage("");
      toast.success("Message received. Our team will reply by email.");
    },
    onError: (error: Error) => toast.error(toUserError(error, "Could not send your message. Try again.")),
  });

  const ready = session
    ? subject.trim().length >= 5 && message.trim().length >= 11
    : name.trim().length > 1 && email.trim().length > 4 && subject.trim().length >= 5 && message.trim().length >= 11;

  const pending = ticket.isPending || publicContact.isPending;

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!ready) return;

    if (website.trim()) {
      toast.success("Message sent.");
      setSubject("");
      setMessage("");
      setWebsite("");
      return;
    }

    if (session) {
      ticket.mutate();
    } else {
      publicContact.mutate();
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-[1.75rem] border border-line-card bg-surface p-6 shadow-soft-lg lg:p-8"
    >
      <h2 className="text-2xl font-extrabold tracking-[-0.03em]">Send us a message</h2>
      <p className="mt-2 text-sm leading-relaxed text-ink-2">
        {session
          ? "This opens a support ticket on your account, so whoever picks it up already has your details and you can follow the whole thread."
          : "Send a note directly to our support team and we will reply to your email."}
      </p>

      <div className="mt-6 space-y-4">
        {!session ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="contact-name">Your name</Label>
              <Input
                id="contact-name"
                value={name}
                maxLength={100}
                onChange={(event) => setName(cleanName(event.target.value))}
                autoComplete="name"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="contact-email">Your email</Label>
              <Input
                id="contact-email"
                type="email"
                value={email}
                maxLength={254}
                onChange={(event) => setEmail(cleanText(event.target.value, 254).trim())}
                autoComplete="email"
                required
              />
            </div>
          </div>
        ) : (
          <p className="rounded-xl border border-line-card bg-subtle px-3 py-2.5 text-xs text-ink-2">
            Sending as {user?.email}
          </p>
        )}

        <div className="space-y-2">
          <Label htmlFor="contact-category">What is it about?</Label>
          <Select
            id="contact-category"
            value={category}
            onChange={setCategory}
            options={TICKET_CATEGORIES.map((option) => ({ value: option.id, label: option.label }))}
            className="h-auto w-full justify-between rounded-xl border border-line-card bg-surface px-4 py-[11px] text-sm font-medium shadow-soft-sm"
          />
        </div>

        {session ? (
          <SignedInProjectPicker
            value={projectId}
            onChange={(nextId, nextTitle) => {
              setProjectId(nextId);
              setProjectTitle(nextTitle);
            }}
          />
        ) : null}

        <div className="space-y-2">
          <Label htmlFor="contact-subject">Subject</Label>
          <Input
            id="contact-subject"
            value={subject}
            maxLength={120}
            onChange={(event) => setSubject(cleanText(event.target.value, 120))}
            placeholder="A short summary"
            required
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="contact-message">Message</Label>
          <Textarea
            id="contact-message"
            rows={5}
            value={message}
            maxLength={4000}
            onChange={(event) => setMessage(cleanText(event.target.value, 4000))}
            placeholder="Tell us what is going on."
            required
          />
        </div>

        <div aria-hidden="true" className="absolute -left-[9999px] top-0 h-px w-px overflow-hidden">
          <label htmlFor="contact-website">Website</label>
          <input
            id="contact-website"
            type="text"
            tabIndex={-1}
            autoComplete="off"
            value={website}
            onChange={(event) => setWebsite(event.target.value)}
          />
        </div>
      </div>

      {sentPublic ? (
        <div
          role="status"
          className="mt-5 flex items-start gap-2.5 rounded-xl border border-success-ink/20 bg-success-bg px-4 py-3"
        >
          <Check className="mt-0.5 h-4 w-4 shrink-0 text-success-ink" aria-hidden="true" />
          <p className="text-xs font-semibold leading-snug text-success-ink">
            Thanks, your message has been sent to Dolancer support. We reply within 24 hours.
          </p>
        </div>
      ) : null}

      <Button type="submit" size="lg" className="mt-6 w-full" disabled={!ready || pending}>
        <Send className="h-4 w-4" aria-hidden="true" />
        {pending
          ? "Sending..."
          : session
            ? "Open a support ticket"
            : "Send message"}
      </Button>

      {!ready ? (
        <p className="mt-3 text-center text-xs text-ink-muted">
          Fill in the fields above to continue.
        </p>
      ) : null}
    </form>
  );
}
