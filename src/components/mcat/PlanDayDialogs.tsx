import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { McatPlanOccurrence } from "@/lib/mcat/plan";
import { pluralize } from "@/lib/mcat/ui-format";

function useSubmit(onConfirm: () => Promise<void>, onDone: () => void) {
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    setSaving(true);
    try {
      await onConfirm();
      onDone();
    } catch {
      // The hook already showed the error; keep the dialog open.
    } finally {
      setSaving(false);
    }
  };
  return { saving, submit };
}

/** Skip a plan day with a reason (spec §14.1). */
export function SkipOccurrenceDialog({
  occurrence,
  onClose,
  onConfirm,
}: {
  occurrence: McatPlanOccurrence | null;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
}) {
  return (
    <Dialog open={occurrence !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        {occurrence ? <SkipForm key={occurrence.id} occurrence={occurrence} onClose={onClose} onConfirm={onConfirm} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function SkipForm({ occurrence, onClose, onConfirm }: { occurrence: McatPlanOccurrence; onClose: () => void; onConfirm: (reason: string) => Promise<void> }) {
  const [reason, setReason] = useState("");
  const { saving, submit } = useSubmit(() => onConfirm(reason.trim()), onClose);
  return (
    <>
      <DialogHeader>
        <DialogTitle>Skip day {occurrence.template_day_index}</DialogTitle>
        <DialogDescription>
          Skipping moves the plan past “{occurrence.title}”. A reason keeps the plan honest when you look back.
        </DialogDescription>
      </DialogHeader>
      <textarea
        className="input-dark min-h-24 w-full"
        placeholder="Why are you skipping this day?"
        aria-label="Reason for skipping"
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      <DialogFooter>
        <button type="button" className="btn-secondary" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn-primary" onClick={() => void submit()} disabled={!reason.trim() || saving}>
          {saving ? "Skipping…" : "Skip day"}
        </button>
      </DialogFooter>
    </>
  );
}

/** Reschedule a plan day; it stays actionable on the new date (spec §14.1). */
export function MoveOccurrenceDialog({
  occurrence,
  today,
  onClose,
  onConfirm,
}: {
  occurrence: McatPlanOccurrence | null;
  today: string;
  onClose: () => void;
  onConfirm: (newDate: string) => Promise<void>;
}) {
  return (
    <Dialog open={occurrence !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        {occurrence ? <MoveForm key={occurrence.id} occurrence={occurrence} today={today} onClose={onClose} onConfirm={onConfirm} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function MoveForm({
  occurrence,
  today,
  onClose,
  onConfirm,
}: {
  occurrence: McatPlanOccurrence;
  today: string;
  onClose: () => void;
  onConfirm: (newDate: string) => Promise<void>;
}) {
  const [date, setDate] = useState(occurrence.planned_date < today ? today : occurrence.planned_date);
  const { saving, submit } = useSubmit(() => onConfirm(date), onClose);
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= today;
  return (
    <>
      <DialogHeader>
        <DialogTitle>Reschedule day {occurrence.template_day_index}</DialogTitle>
        <DialogDescription>
          The day keeps its place in the plan's order; only its date changes. If it has a task in your Daily OS, that task moves too.
        </DialogDescription>
      </DialogHeader>
      <label className="block text-[10px] uppercase tracking-wider text-muted-foreground">
        New date
        <input className="input-dark mt-1 w-full" type="date" min={today} value={date} onChange={(event) => setDate(event.target.value)} />
      </label>
      <DialogFooter>
        <button type="button" className="btn-secondary" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn-primary" onClick={() => void submit()} disabled={!valid || saving}>
          {saving ? "Saving…" : "Reschedule"}
        </button>
      </DialogFooter>
    </>
  );
}

/** Restart Phase 0 from a chosen date (spec §15.1). */
export function RestartPlanDialog({
  open,
  today,
  daysCompleted,
  onClose,
  onConfirm,
}: {
  open: boolean;
  today: string;
  daysCompleted: number;
  onClose: () => void;
  onConfirm: (startDate: string) => Promise<void>;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-md">
        {open ? <RestartForm today={today} daysCompleted={daysCompleted} onClose={onClose} onConfirm={onConfirm} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function RestartForm({
  today,
  daysCompleted,
  onClose,
  onConfirm,
}: {
  today: string;
  daysCompleted: number;
  onClose: () => void;
  onConfirm: (startDate: string) => Promise<void>;
}) {
  const [startDate, setStartDate] = useState(today);
  const { saving, submit } = useSubmit(() => onConfirm(startDate), onClose);
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(startDate) && startDate >= today;
  return (
    <>
      <DialogHeader>
        <DialogTitle>Restart Phase 0</DialogTitle>
        <DialogDescription>
          A fresh 70-day plan starts on the date you pick. Your current plan is archived: its {pluralize(daysCompleted, "finished day")} and
          every logged session stay in your history, unfinished days are marked skipped, and their open Daily OS tasks are archived.
        </DialogDescription>
      </DialogHeader>
      <label className="block text-[10px] uppercase tracking-wider text-muted-foreground">
        Start date
        <input className="input-dark mt-1 w-full" type="date" min={today} value={startDate} onChange={(event) => setStartDate(event.target.value)} />
      </label>
      <DialogFooter>
        <button type="button" className="btn-secondary" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn-primary" onClick={() => void submit()} disabled={!valid || saving}>
          {saving ? "Restarting…" : "Restart plan"}
        </button>
      </DialogFooter>
    </>
  );
}
