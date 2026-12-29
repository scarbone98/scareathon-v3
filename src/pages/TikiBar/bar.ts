import { useEffect, useMemo, useRef } from "react";
import type { Session } from "@supabase/supabase-js";
import { fetchWithAuth } from "../../fetchWithAuth";

// The Tiki Bar's side of its messages with the page (what each does is in the game's
// scripts/account_link.gd). There is one bar, for everybody to see; the server says whether whoever is
// here may change it (the site's admins: server/routes/tikiBar.js), and refuses anybody else's changes
// whatever the game says.

type List = { drinks: unknown[]; deleted?: Record<string, number> };

// (a browser won't carry more than this for a page that's going)
const KEEPALIVE_MOST = 40_000;

async function ask<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetchWithAuth(path, init);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return ((await response.json()) as { data: T }).data;
}

const send = (method: string, body: object): RequestInit => {
  const text = JSON.stringify(body);
  return { method, headers: { "Content-Type": "application/json" }, body: text, keepalive: text.length < KEEPALIVE_MOST };
};

export function useBar(session: Session | null | undefined, tell: (message: Record<string, unknown>) => void) {
  const who = session?.user.id ?? "";
  const latest = useRef({ who, tell });
  latest.current = { who, tell };
  const greeted = useRef(false);

  const bar = useMemo(() => {
    let turn = 0;
    // `list`: the drinks only this device has, from when everybody had a list of their own
    const open = async (list?: unknown) => {
      const mine = ++turn;
      let answer: Record<string, unknown>;
      try {
        const { drinks, canEdit } = await ask<{ drinks: unknown[] | null; canEdit: boolean }>("/tiki-bar/drinks");
        // (the session may still be being read, though the server's already been told who it is)
        for (let i = 0; canEdit && !latest.current.who && i < 25; i += 1) await new Promise((done) => window.setTimeout(done, 200));
        const { who } = latest.current;
        if (canEdit && who) {
          const { bar } = await ask<{ bar: List | null }>("/tiki-bar/open", send("POST", list ? { list } : {}));
          answer = { canEdit, who, bar, joined: Boolean(list) };
        } else answer = { canEdit: false, drinks };
      } catch {
        answer = { failed: true, who: latest.current.who };
      }
      // (asked again, or somebody signed in or out, since)
      if (mine === turn && (!answer.who || answer.who === latest.current.who)) latest.current.tell({ type: "TIKIBAR_BAR", ...answer });
    };
    const keep = async (list: unknown) => {
      const { who } = latest.current;
      let answer: Record<string, unknown>;
      try {
        answer = { canEdit: true, who, saved: true, ...(await ask<{ bar: List | null }>("/tiki-bar/drinks", send("PUT", { list }))) };
      } catch {
        answer = { failed: true, who };
      }
      if (who === latest.current.who) latest.current.tell({ type: "TIKIBAR_BAR", ...answer });
    };
    return {
      // Whether it was a message about the bar. Only for a change by whoever is signed in now
      hear: (data: { type?: unknown; version?: unknown; who?: unknown; list?: unknown } | null) => {
        if (data?.type === "TIKIBAR_HELLO" && Number(data.version) >= 2) {
          greeted.current = true;
          void open();
        } else if (data?.type === "TIKIBAR_JOIN") {
          if (data.who && data.who === latest.current.who) void open(data.list);
        } else if (data?.type === "TIKIBAR_CHANGE") {
          if (data.who && data.who === latest.current.who) void keep(data.list);
        } else return false;
        return true;
      },
      open,
    };
  }, []);

  // Signed in or out while it's open (in another tab, say): what they may do has changed
  useEffect(() => {
    if (greeted.current) void bar.open();
  }, [who, bar]);

  return bar;
}
