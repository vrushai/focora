import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Clock3, Timer, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

type GroupFocusRoomProps = {
  groupId: string;
  members: Tables<"group_members">[];
  tasks: Tables<"group_tasks">[];
  done: Tables<"group_task_done">[];
};

const DURATIONS = [25, 50, 90] as const;

export function GroupFocusRoom({ groupId, members, tasks, done }: GroupFocusRoomProps) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [focusMinutes, setFocusMinutes] = useState(25);
  const [selectedTaskId, setSelectedTaskId] = useState("");
  const [pending, setPending] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const roomQuery = useQuery({
    queryKey: ["group-focus-room", groupId],
    refetchInterval: 3000,
    queryFn: async () => {
      const { data: rooms, error: roomError } = await supabase
        .from("group_focus_sessions")
        .select("*")
        .eq("group_id", groupId)
        .is("finished_at", null)
        .order("created_at", { ascending: false })
        .limit(1);
      if (roomError) throw roomError;

      const session = rooms?.[0] ?? null;
      if (!session) return { session: null, participants: [] as Tables<"group_focus_participants">[] };

      const { data: participants, error: participantsError } = await supabase
        .from("group_focus_participants")
        .select("*")
        .eq("session_id", session.id)
        .order("joined_at");
      if (participantsError) throw participantsError;
      return { session, participants: participants ?? [] };
    },
  });

  const session = roomQuery.data?.session ?? null;
  const participants = roomQuery.data?.participants ?? [];
  const sessionExpired = !!session?.ends_at && new Date(session.ends_at).getTime() <= now;
  const isInRoom = !!user && participants.some((participant) => participant.user_id === user.id);
  const selectedTask = tasks.find((task) => task.id === selectedTaskId);
  const availableTasks = tasks.filter((task) => {
    const targetCount = task.assigned_to ? 1 : members.length;
    return done.filter((item) => item.task_id === task.id).length < targetCount;
  });
  const remainingSeconds = session?.ends_at
    ? Math.max(0, Math.ceil((new Date(session.ends_at).getTime() - now) / 1000))
    : null;
  const clock = remainingSeconds === null
    ? null
    : `${String(Math.floor(remainingSeconds / 60)).padStart(2, "0")}:${String(remainingSeconds % 60).padStart(2, "0")}`;

  const refreshRoom = async () => {
    await queryClient.invalidateQueries({ queryKey: ["group-focus-room", groupId] });
  };

  const startRoom = async () => {
    if (pending || session && !sessionExpired) return;
    setPending(true);
    const { data: createdId, error } = await supabase.rpc("start_group_focus", {
      _group_id: groupId,
      _planned_min: focusMinutes,
      _subject: selectedTask?.title ?? "Group study",
    });
    setPending(false);
    if (error || !createdId) {
      toast.error(error?.message ?? "Couldn't start a shared focus room. Please try again.");
      return;
    }
    toast.success("Room created — the shared timer starts when another member joins.");
    await refreshRoom();
  };

  const joinRoom = async () => {
    if (!session || pending) return;
    setPending(true);
    const { error } = await supabase.rpc("join_group_focus", { _session_id: session.id });
    setPending(false);
    if (error) {
      toast.error(error.message || "Couldn't join the shared focus room.");
      return;
    }
    await refreshRoom();
  };

  const leaveRoom = async () => {
    if (!session || pending) return;
    setPending(true);
    const { error } = await supabase.rpc("leave_group_focus", { _session_id: session.id });
    setPending(false);
    if (error) {
      toast.error(error.message || "Couldn't leave the shared focus room.");
      return;
    }
    await refreshRoom();
  };

  return (
    <section className="space-y-4 rounded-2xl border bg-card p-4" aria-labelledby="group-focus-title">
      <div className="flex items-start gap-3">
        <div className="rounded-lg bg-primary/10 p-2 text-primary"><Timer className="size-5" /></div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 id="group-focus-title" className="font-semibold">Shared group focus</h3>
            {session && !sessionExpired && (
              <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
                {session.ends_at ? "In session" : "Waiting for a member"}
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">The same countdown starts when two group members are in the room.</p>
        </div>
      </div>

      {roomQuery.isError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          <span>Couldn't load the shared room. Your group access is unchanged.</span>
          <Button size="sm" variant="outline" onClick={() => roomQuery.refetch()}>Retry</Button>
        </div>
      )}

      {session && !sessionExpired ? (
        <div className="space-y-4 border-t pt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase text-muted-foreground">Current study</p>
              <p className="mt-1 break-words font-medium">{session.subject}</p>
            </div>
            <div className="flex items-center gap-2 rounded-lg bg-muted px-3 py-2 font-mono text-2xl font-semibold tabular-nums" aria-live="polite">
              <Timer className="size-5 text-primary" />
              {clock ?? "Waiting"}
            </div>
          </div>

          {session.started_at && session.ends_at ? (
            <div className="grid grid-cols-2 gap-3 rounded-lg bg-muted/50 p-3 text-sm">
              <div><p className="text-xs text-muted-foreground">Started</p><p className="mt-1 font-medium">{new Date(session.started_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</p></div>
              <div><p className="text-xs text-muted-foreground">Ends</p><p className="mt-1 font-medium">{new Date(session.ends_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</p></div>
            </div>
          ) : (
            <p className="rounded-lg bg-muted/50 p-3 text-sm text-muted-foreground">
              {session.planned_min} minutes planned. The start and end times will appear when the second member joins.
            </p>
          )}

          <div className="space-y-2">
            <p className="flex items-center gap-2 text-sm font-medium"><Users className="size-4 text-primary" /> In the room · {participants.length}</p>
            <div className="flex flex-wrap gap-2">
              {participants.map((participant) => {
                const member = members.find((item) => item.user_id === participant.user_id);
                const label = participant.user_id === user?.id ? "You" : member?.display_name || "Group member";
                return <span key={participant.user_id} className="rounded-full border px-3 py-1 text-sm">{label}</span>;
              })}
            </div>
          </div>

          {isInRoom ? (
            <Button type="button" variant="outline" className="w-full" onClick={leaveRoom} disabled={pending}>Leave room</Button>
          ) : (
            <Button type="button" className="w-full" onClick={joinRoom} disabled={pending || sessionExpired}>
              <Users className="size-4" /> Join shared session
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-4 border-t pt-4">
          {sessionExpired && <p className="rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">The previous shared session has ended. You can start another one.</p>}
          {roomQuery.isLoading ? (
            <p className="text-sm text-muted-foreground">Checking for a shared room…</p>
          ) : (
            <>
              <div className="space-y-2">
                <Label htmlFor={`focus-task-${groupId}`}>Study task</Label>
                <select
                  id={`focus-task-${groupId}`}
                  value={selectedTaskId}
                  onChange={(event) => setSelectedTaskId(event.target.value)}
                  className="h-11 w-full rounded-md border bg-background px-3 text-sm"
                >
                  <option value="">Group study (no task)</option>
                  {availableTasks.map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}
                </select>
              </div>

              <div className="space-y-2">
                <Label>Session length</Label>
                <div className="grid grid-cols-3 gap-2">
                  {DURATIONS.map((minutes) => (
                    <Button key={minutes} type="button" variant={focusMinutes === minutes ? "default" : "outline"} className="h-10" onClick={() => setFocusMinutes(minutes)}>
                      {minutes} min
                    </Button>
                  ))}
                </div>
                <div className="flex items-center gap-3">
                  <Clock3 className="size-4 shrink-0 text-muted-foreground" />
                  <Input
                    type="number"
                    min={5}
                    max={240}
                    step={5}
                    value={focusMinutes}
                    onChange={(event) => setFocusMinutes(Math.min(240, Math.max(5, Number(event.target.value) || 5)))}
                    aria-label="Custom session length in minutes"
                    className="h-10 w-28"
                  />
                  <span className="text-xs text-muted-foreground">Custom · 5–240 minutes</span>
                </div>
              </div>

              <Button type="button" className="w-full" onClick={startRoom} disabled={pending || roomQuery.isLoading}>
                <Timer className="size-4" /> Start shared timer
              </Button>
            </>
          )}
        </div>
      )}
    </section>
  );
}