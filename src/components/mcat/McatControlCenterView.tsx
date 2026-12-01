import { useState } from "react";
import { AlertTriangle, Clock, Flag, FlaskConical, Layers, RefreshCw, TrendingUp } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CollapsibleSection, PageDecisionHeader } from "@/components/ui-kit";
import { ActiveSessionCard } from "@/components/mcat/ActiveSessionCard";
import { CarsTab } from "@/components/mcat/CarsTab";
import { LogSessionDialog, type McatLogRequest } from "@/components/mcat/LogSessionDialog";
import { NeedsLoggingPanel } from "@/components/mcat/NeedsLoggingPanel";
import { OverduePanel } from "@/components/mcat/OverduePanel";
import { MoveOccurrenceDialog, RestartPlanDialog, SkipOccurrenceDialog } from "@/components/mcat/PlanDayDialogs";
import { PlanScheduleCard } from "@/components/mcat/PlanScheduleCard";
import { PlanStateCard } from "@/components/mcat/PlanStateCard";
import { PracticeTab } from "@/components/mcat/PracticeTab";
import { HeroStat } from "@/components/mcat/primitives";
import { ReviewTab } from "@/components/mcat/ReviewTab";
import { RoadmapCard } from "@/components/mcat/RoadmapCard";
import { StudyPanels } from "@/components/mcat/StudyPanels";
import { TodayCommandCard } from "@/components/mcat/TodayCommandCard";
import { TopicDetailDialog } from "@/components/mcat/TopicDetailDialog";
import { TopicsTab } from "@/components/mcat/TopicsTab";
import { WeeklyProgressCard } from "@/components/mcat/WeeklyProgressCard";
import type { UseMcatControlCenter } from "@/hooks/useMcatControlCenter";
import type { McatLogPrefill } from "@/lib/mcat/actions";
import { getMcatInsights } from "@/lib/mcat/insights";
import type { McatPlanOccurrence } from "@/lib/mcat/plan";
import { planDayStudyDate } from "@/lib/mcat/snapshot";
import { canLogPlanDay, timerFinishedDay, timerStopsAt } from "@/lib/mcat/timer";
import { topicIdForOccurrence } from "@/lib/mcat/topic-map";
import type { McatControlCenterSnapshot, McatControlCenterStatus } from "@/lib/mcat/types";
import { cn } from "@/lib/utils";

const DAILY_GOAL_MINUTES = 60;

const STATUS_LABEL: Record<McatControlCenterStatus, string> = {
  unauthenticated: "Not signed in",
  loading: "Loading…",
  ready: "Synced",
  partial: "Partly loaded",
  stale: "Showing saved data",
  error: "Couldn't load",
};

const STATUS_TONE: Record<McatControlCenterStatus, string> = {
  unauthenticated: "border-border bg-muted/40 text-muted-foreground",
  loading: "border-border bg-muted/40 text-muted-foreground",
  ready: "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  partial: "border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  stale: "border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  error: "border-destructive/25 bg-destructive/10 text-destructive",
};

function Header({ status, failedQueries }: { status: McatControlCenterStatus; failedQueries: string[] }) {
  return (
    <PageDecisionHeader title="MCAT" question="What should I study right now?">
      <span className="rounded-full border border-primary/25 bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
        Foundation Builder
      </span>
      <span
        className={cn("rounded-full border px-3 py-1 text-xs font-semibold", STATUS_TONE[status])}
        title={failedQueries.length ? `Couldn't load: ${failedQueries.join(", ")}` : undefined}
      >
        {STATUS_LABEL[status]}
      </span>
    </PageDecisionHeader>
  );
}

/** The whole MCAT Study Control Center page, driven by useMcatControlCenter. */
export function McatControlCenterView({ mcat }: { mcat: UseMcatControlCenter }) {
  if (mcat.status === "unauthenticated" || !mcat.snapshot) {
    return (
      <div className="space-y-6 animate-in fade-in duration-500">
        <Header status={mcat.status} failedQueries={mcat.failedQueries} />
        <div className="card-surface p-6 text-sm text-muted-foreground">
          {mcat.status === "unauthenticated" ? (
            mcat.hasSupabaseConfig ? (
              "Log in to sync your MCAT plan and progress."
            ) : (
              "Cloud sync isn't configured for this build, so the MCAT plan can't load."
            )
          ) : mcat.status === "error" ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>
                Your MCAT data didn't load{mcat.errorMessage ? `: ${mcat.errorMessage}` : "."}
              </span>
              <button type="button" className="btn-secondary flex items-center gap-2" onClick={() => void mcat.refetch()}>
                <RefreshCw size={14} />
                Try again
              </button>
            </div>
          ) : (
            <span role="status">Loading your MCAT control center…</span>
          )}
        </div>
      </div>
    );
  }
  return <ControlCenter mcat={mcat} snapshot={mcat.snapshot} />;
}

function ControlCenter({ mcat, snapshot }: { mcat: UseMcatControlCenter; snapshot: McatControlCenterSnapshot }) {
  const insights = getMcatInsights(snapshot);
  const [tab, setTab] = useState("today");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [logRequest, setLogRequest] = useState<McatLogRequest | null>(null);
  const [topicDetailId, setTopicDetailId] = useState<string | null>(null);
  const [skipId, setSkipId] = useState<string | null>(null);
  const [moveId, setMoveId] = useState<string | null>(null);
  const [restartOpen, setRestartOpen] = useState(false);

  const { command, occurrence, committedTask } = snapshot.today;
  const occurrenceById = (id: string | null) => (id ? snapshot.occurrences.find((o) => o.id === id) ?? null : null);
  const topicFor = (o: McatPlanOccurrence) => topicIdForOccurrence(o, snapshot.topics);
  const recommendedTopicId = (occurrence && topicFor(occurrence)) ?? snapshot.weakTopics[0]?.id ?? null;
  // A timer still on a finished day only waits to be logged (spec §15.6).
  const timerDay = mcat.activeSession ? timerFinishedDay(mcat.activeSession, snapshot) : null;
  const timerInProgress = Boolean(mcat.activeSession) && !timerDay;

  // Every mutation toasts its own failure (the hook); here we only track busy state.
  const act = async (key: string, work: () => Promise<unknown>) => {
    setBusyKey(key);
    try {
      await work();
    } catch {
      // already reported
    } finally {
      setBusyKey(null);
    }
  };

  // A timer still on this day holds the real minutes (for example after "log
  // later", or when the day was finished in the Daily OS), so use it rather
  // than the plan estimate. Stopping it pauses it; logging the day clears it.
  const logPlanDay = (o: McatPlanOccurrence, prefill: McatLogPrefill | null = null) => {
    const timed = prefill ?? (mcat.activeSession?.occurrenceId === o.id ? mcat.stopTimer() : null);
    setLogRequest({
      occurrenceId: o.id,
      topicId: timed?.topicId ?? topicFor(o),
      minutes: timed?.minutes ?? o.estimated_minutes,
      minutesFromTimer: Boolean(timed),
      timerStartedAt: timed?.timerStartedAt ?? null,
      source: "plan",
      planTitle: o.title,
      studyDate: planDayStudyDate(o, snapshot.asOfDate),
      today: snapshot.asOfDate,
    });
  };

  const onPrimary = () => {
    if (command.state === "unseeded") return void act("command", mcat.seedPlan);
    if (command.state === "plan_complete") return setRestartOpen(true);
    if (!occurrence) return;
    if (command.state === "ready" || command.state === "overdue") {
      return void act("command", () => mcat.startOccurrence(occurrence.id));
    }
    if (command.state === "in_progress") {
      return void act("command", async () => {
        const prefill = await mcat.markDone(occurrence.id);
        // A timed day goes straight to logging with the real minutes (spec §15.6).
        // Keep the topic the timer was on; the user may have switched it.
        if (prefill) logPlanDay(occurrence, prefill);
      });
    }
    if (command.state === "completed_needs_logging") logPlanDay(occurrence);
  };

  const stopTimer = () => {
    const prefill = mcat.stopTimer();
    if (!prefill) return;
    const planDay = occurrenceById(prefill.occurrenceId);
    setLogRequest({
      occurrenceId: prefill.occurrenceId,
      topicId: prefill.topicId,
      minutes: prefill.minutes,
      timerStartedAt: prefill.timerStartedAt,
      source: "timer",
      planTitle: planDay?.title ?? null,
    });
  };

  const { summary } = insights;
  const goalPct = Math.min(100, Math.round((insights.todayMinutes / DAILY_GOAL_MINUTES) * 100));

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <Header status={mcat.status} failedQueries={mcat.failedQueries} />

      {mcat.status === "stale" || mcat.status === "partial" ? (
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          <span>
            {mcat.status === "stale"
              ? "Showing your last saved MCAT data — the latest refresh didn't finish."
              : `Some MCAT data didn't load (${mcat.failedQueries.join(", ")}), so a few figures may be incomplete.`}
          </span>
        </div>
      ) : null}

      <PlanStateCard
        planState={snapshot.planState}
        committedTask={committedTask}
        busy={busyKey === "command"}
        onSeed={() => void act("command", mcat.seedPlan)}
        onRestart={() => setRestartOpen(true)}
      />

      <TodayCommandCard
        command={command}
        occurrence={occurrence}
        busy={busyKey === "command"}
        onPrimary={onPrimary}
        onSkip={() => occurrence && setSkipId(occurrence.id)}
        onMove={() => occurrence && setMoveId(occurrence.id)}
        onViewTopic={occurrence && topicFor(occurrence) ? () => setTopicDetailId(topicFor(occurrence)) : undefined}
      />

      <ActiveSessionCard
        activeSession={mcat.activeSession}
        finishedDay={
          timerDay && mcat.activeSession
            ? {
                title: timerDay.title,
                canLog: canLogPlanDay(snapshot, timerDay.id),
                stopsAt: timerStopsAt(mcat.activeSession, snapshot),
              }
            : null
        }
        topics={snapshot.topics}
        defaultTopicId={recommendedTopicId}
        onStart={(topicId) => mcat.startTimer(topicId, null)}
        onPause={mcat.pauseTimer}
        onResume={mcat.resumeTimer}
        onStop={stopTimer}
        onCancel={mcat.cancelTimer}
        onChangeTopic={mcat.setTimerTopic}
        onLogFinishedDay={timerDay ? () => logPlanDay(timerDay) : undefined}
      />

      <NeedsLoggingPanel
        needsLogging={snapshot.needsLogging}
        busyId={busyKey}
        onLog={(id) => {
          const o = occurrenceById(id);
          if (o) logPlanDay(o);
        }}
        onDismiss={(id) => void act(id, () => mcat.dismissLogging(id))}
      />

      <OverduePanel
        overdue={snapshot.overdue}
        isStale={snapshot.planState.isStale}
        busyId={busyKey}
        onDoNow={(id) => void act(id, () => mcat.startOccurrence(id))}
        onReschedule={setMoveId}
        onSkip={setSkipId}
        onRestart={() => setRestartOpen(true)}
      />

      <WeeklyProgressCard weekly={snapshot.weeklyProgress} />

      {snapshot.planState.seeded ? (
        <CollapsibleSection title="Plan schedule" subtitle="All 70 plan days, week by week" defaultOpen={false}>
          <PlanScheduleCard occurrences={snapshot.occurrences} today={snapshot.asOfDate} />
        </CollapsibleSection>
      ) : null}

      <CollapsibleSection title="Metrics" subtitle="Study pace, accuracy, CARS, and cards" defaultOpen={false}>
        <section className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <HeroStat
            icon={<Flag size={14} />}
            label="Streak"
            value={`${snapshot.metrics.streak} day${snapshot.metrics.streak === 1 ? "" : "s"}`}
            tone={snapshot.metrics.streak >= 3 ? "good" : snapshot.metrics.streak === 0 ? "muted" : "warn"}
          />
          <HeroStat
            icon={<Clock size={14} />}
            label="Today"
            value={`${insights.todayMinutes} / ${DAILY_GOAL_MINUTES} min`}
            tone={goalPct >= 100 ? "good" : goalPct >= 50 ? "warn" : "muted"}
            progress={goalPct}
          />
          <HeroStat
            icon={<TrendingUp size={14} />}
            label="Week accuracy"
            value={summary.questionsAttempted > 0 ? `${summary.accuracy}%` : "Not enough data yet"}
          />
          <HeroStat
            icon={<FlaskConical size={14} />}
            label="CARS this week"
            value={`${summary.carsPassageCountThisWeek}`}
            tone={summary.carsPassageCountThisWeek === 0 ? "warn" : "good"}
          />
          <HeroStat icon={<Layers size={14} />} label="Flashcards due" value={`${snapshot.metrics.flashcardsDue}`} />
        </section>
        <div className="mt-4">
          <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
            <span>Foundation</span>
            <span>{snapshot.metrics.foundationProgressPct}% of topics started</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-primary transition-all duration-500"
              style={{ width: `${snapshot.metrics.foundationProgressPct}%` }}
            />
          </div>
        </div>
      </CollapsibleSection>

      <CollapsibleSection title="Roadmap" subtitle="Phase gates and locked future phases" defaultOpen={false}>
        <RoadmapCard />
      </CollapsibleSection>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="grid w-full grid-cols-5 lg:inline-flex lg:w-auto">
          <TabsTrigger value="today">Today</TabsTrigger>
          <TabsTrigger value="practice">Practice</TabsTrigger>
          <TabsTrigger value="topics">Topics</TabsTrigger>
          <TabsTrigger value="cars">CARS</TabsTrigger>
          <TabsTrigger value="review">Review</TabsTrigger>
        </TabsList>
        <TabsContent value="today" className="mt-4 space-y-4">
          <StudyPanels
            topics={snapshot.topics}
            insights={insights}
            onSelectTopic={setTopicDetailId}
            onLogSession={() => setLogRequest({ occurrenceId: null, topicId: recommendedTopicId, minutes: 35, source: "manual" })}
            onDeleteSession={(id) => void act(id, () => mcat.deleteSession(id))}
            onDeleteCarsEntry={(id) => void act(id, () => mcat.deleteCarsEntry(id))}
            onReview={(topicId, rating) => void act(topicId, () => mcat.reviewTopic(topicId, rating))}
          />
        </TabsContent>
        <TabsContent value="practice" className="mt-4 space-y-4">
          <PracticeTab
            topics={snapshot.topics}
            sessions={snapshot.sessions}
            errors={snapshot.errors}
            defaultTopicId={recommendedTopicId}
            onSelectTopic={setTopicDetailId}
            onLogSession={() => setLogRequest({ occurrenceId: null, topicId: recommendedTopicId, minutes: 35, source: "manual" })}
            onDeleteSession={(id) => void act(id, () => mcat.deleteSession(id))}
            onAddError={mcat.addError}
            onResolveError={(id, resolved) => void act(id, () => mcat.resolveError(id, resolved))}
            onDeleteError={(id) => void act(id, () => mcat.deleteError(id))}
          />
        </TabsContent>
        <TabsContent value="topics" className="mt-4 space-y-4">
          <TopicsTab
            topics={snapshot.topics}
            scoredTopics={summary.scoredTopics}
            onSelectTopic={setTopicDetailId}
            onSetStatus={(topicId, status) => void act(topicId, () => mcat.setTopicStatus(topicId, status))}
          />
        </TabsContent>
        <TabsContent value="cars" className="mt-4 space-y-4">
          <CarsTab
            entries={snapshot.carsEntries}
            insights={insights}
            onSubmit={mcat.addCarsEntry}
            onDelete={(id) => void act(id, () => mcat.deleteCarsEntry(id))}
          />
        </TabsContent>
        <TabsContent value="review" className="mt-4 space-y-4">
          <ReviewTab snapshot={snapshot} insights={insights} />
        </TabsContent>
      </Tabs>

      <LogSessionDialog request={logRequest} topics={snapshot.topics} onClose={() => setLogRequest(null)} onSubmit={mcat.logSession} />
      <TopicDetailDialog
        topicId={topicDetailId}
        snapshot={snapshot}
        onClose={() => setTopicDetailId(null)}
        timerActive={timerInProgress}
        onStartSession={(topicId) => {
          setTopicDetailId(null);
          // A timer in progress is pointed at this topic, keeping its minutes
          // and plan day. One waiting to log a finished day gives way.
          mcat.startTopicSession(topicId);
        }}
        onReview={(topicId, rating) => void act(topicId, () => mcat.reviewTopic(topicId, rating))}
        onSetStatus={(topicId, status) => void act(topicId, () => mcat.setTopicStatus(topicId, status))}
      />
      <SkipOccurrenceDialog
        occurrence={occurrenceById(skipId)}
        onClose={() => setSkipId(null)}
        onConfirm={(reason) => (skipId ? mcat.skipOccurrence(skipId, reason) : Promise.resolve())}
      />
      <MoveOccurrenceDialog
        occurrence={occurrenceById(moveId)}
        today={snapshot.asOfDate}
        onClose={() => setMoveId(null)}
        onConfirm={(date) => (moveId ? mcat.moveOccurrence(moveId, date) : Promise.resolve())}
      />
      <RestartPlanDialog
        open={restartOpen}
        today={snapshot.asOfDate}
        daysCompleted={snapshot.planState.daysCompleted}
        onClose={() => setRestartOpen(false)}
        onConfirm={mcat.restartPlan}
      />
    </div>
  );
}
