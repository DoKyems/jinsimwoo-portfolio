"use client";
import { useCallback, useEffect, useRef, useState, type ComponentType } from "react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Download, LoaderCircle, RefreshCw } from "lucide-react";
import { initialMenu } from "@/shared/menu.mjs";
import { canEditInBrowser } from "@/shared/edit-device.mjs";
import type { MenuSnapshot } from "@/lib/menu-types";
import type { MenuAdminProps } from "../editor/menu-admin";
import MenuCard from "./menu-card";
export default function MenuApp({ initialSnapshot }: { initialSnapshot?: MenuSnapshot }) {
  const [data, setData] = useState<MenuSnapshot>(() => initialSnapshot ?? ({ ...initialMenu(), revision: 0 }));
  const [category, setCategory] = useState("category-1");
  const [loaded, setLoaded] = useState(Boolean(initialSnapshot));
  const [confirmedOnline, setConfirmedOnline] = useState(false);
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  const [admin, setAdmin] = useState(false);
  const [canEdit, setCanEdit] = useState(false);
  const [AdminPanel, setAdminPanel] = useState<ComponentType<MenuAdminProps> | null>(null);
  const [adminError, setAdminError] = useState("");
  const [adminAttempt, setAdminAttempt] = useState(0);
  const [install, setInstall] = useState(false);
  const requestRunning = useRef(false);
  const appliedRevision = useRef(initialSnapshot?.revision ?? 0);
  const alive = useRef(true);
  const taps = useRef<number[]>([]);
  const menuPanel = useRef<HTMLElement>(null);
  useEffect(() => {
    const pointer = window.matchMedia("(any-pointer: fine)");
    const hover = window.matchMedia("(any-hover: hover)");
    const update = () => {
      const allowed = canEditInBrowser();
      setCanEdit(allowed);
      if (!allowed) {
        taps.current = [];
        setAdmin(false);
      }
    };
    update();
    pointer.addEventListener("change", update);
    hover.addEventListener("change", update);
    window.addEventListener("pageshow", update);
    return () => {
      pointer.removeEventListener("change", update);
      hover.removeEventListener("change", update);
      window.removeEventListener("pageshow", update);
    };
  }, []);
  useEffect(() => {
    if (!canEdit || !admin || AdminPanel) return;
    let current = true;
    setAdminError("");
    void import("../editor/menu-admin")
      .then((module) => {
        if (current) setAdminPanel(() => module.default);
      })
      .catch(() => {
        if (current) setAdminError("관리 화면을 불러오지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.");
      });
    return () => { current = false; };
  }, [canEdit, admin, AdminPanel, adminAttempt]);
  useEffect(() => {
    menuPanel.current?.scrollTo({ top: 0, left: 0 });
  }, [category]);
  const applyData = useCallback((next: MenuSnapshot) => {
    if (next.revision < appliedRevision.current) return;
    appliedRevision.current = next.revision;
    setData((current) => current.revision === next.revision ? current : next);
    setCategory((prev) =>
      next.categories.some((c) => c.id === prev) ? prev : next.categories[0].id,
    );
  }, []);
  const refresh = useCallback(async () => {
    if (requestRunning.current) return;
    requestRunning.current = true;
    try {
      const response = await fetch("/api/menu", {
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      });
      const next = (await response.json()) as MenuSnapshot & { error?: string };
      if (!response.ok) throw new Error(next.error || "메뉴를 불러오지 못했습니다.");
      if (alive.current) {
        applyData(next);
        setLoaded(true);
        setError("");
        setOffline(response.headers.get("X-Menu-Offline") === "1");
        setConfirmedOnline(response.headers.get("X-Menu-Offline") !== "1");
      }
    } catch {
      if (alive.current) {
        setConfirmedOnline(false);
        setError("메뉴를 새로 불러오지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.");
      }
    } finally {
      requestRunning.current = false;
    }
  }, [applyData]);
  useEffect(() => {
    alive.current = true;
    void refresh();
    if ("serviceWorker" in navigator)
      void navigator.serviceWorker.register("/sw.js").catch(() => {});
    return () => {
      alive.current = false;
    };
  }, [refresh]);
  useEffect(() => {
    if (admin) return;
    const update = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = window.setInterval(update, 15000);
    document.addEventListener("visibilitychange", update);
    window.addEventListener("online", update);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("online", update);
    };
  }, [admin, refresh]);
  useEffect(() => {
    const context = (
      document as Document & {
        modelContext?: {
          registerTool: (tool: unknown, options: { signal: AbortSignal }) => void | Promise<void>;
        };
      }
    ).modelContext;
    if (!context?.registerTool) return;
    const lifecycle = new AbortController();
    try {
      void Promise.resolve(
        context.registerTool(
          {
            name: "view_menu_category",
            title: "메뉴 카테고리 보기",
            description: "등록된 카테고리 이름을 선택하여 메뉴판에 표시합니다.",
            inputSchema: {
              type: "object",
              properties: { name: { type: "string" } },
              required: ["name"],
              additionalProperties: false,
            },
            annotations: { readOnlyHint: true, untrustedContentHint: true },
            execute: (input: unknown) => {
              if (
                !input ||
                typeof input !== "object" ||
                !("name" in input) ||
                typeof input.name !== "string"
              )
                throw new Error("카테고리 이름이 필요합니다.");
              const match = data.categories.find((c) => c.name === input.name);
              if (!match) throw new Error("등록되지 않은 카테고리입니다.");
              setCategory(match.id);
              return {
                category: match.name,
                items: data.items
                  .filter((i) => i.categoryId === match.id)
                  .map(({ name, price, unit, description }) => ({
                    name,
                    price,
                    unit,
                    description,
                  })),
              };
            },
          },
          { signal: lifecycle.signal },
        ),
      ).catch(() => {});
    } catch {}
    return () => lifecycle.abort();
  }, [data]);
  function tapLogo() {
    if (!canEditInBrowser()) {
      taps.current = [];
      return;
    }
    const now = Date.now();
    taps.current = [...taps.current.filter((t) => now - t < 1200), now];
    if (taps.current.length >= 3) {
      taps.current = [];
      if (loaded && confirmedOnline && !offline && !error) setAdmin(true);
      else void refresh();
    }
  }
  const activeCategory = data.categories.find((c) => c.id === category) ?? data.categories[0];
  return (
    <div className="app-shell">
      <header className="topbar">
        {canEdit ? (
          <button className="brand-button" aria-label="진심우" onClick={tapLogo}>
            <span className="brand-wordmark">
              <img src="/logo.png" alt="진심우" />
            </span>
          </button>
        ) : (
          <div className="brand-button">
            <span className="brand-wordmark"><img src="/logo.png" alt="진심우" /></span>
          </div>
        )}
        <span className="app-name">메뉴</span>
        <Button
          variant="ghost"
          size="icon"
          className="install-button icon-button"
          aria-label="앱 설치 안내"
          onClick={() => setInstall(true)}
        >
          <Download />
        </Button>
      </header>
      <Tabs value={activeCategory.id} onValueChange={setCategory} className="menu-layout">
        <nav className="category-nav" aria-label="메뉴 카테고리">
          <TabsList className="category-list" aria-label="메뉴 종류">
            {data.categories.map((c) => (
              <TabsTrigger className="category-tab" key={c.id} value={c.id}>
                {c.name}
              </TabsTrigger>
            ))}
          </TabsList>
        </nav>
        <main className="menu-main" ref={menuPanel}>
          {(error || offline) && (
            <div className="connection-notice" role="status">
              <p>
                {error ||
                  (offline ? "인터넷 연결이 없어 마지막으로 확인한 메뉴를 표시합니다." : "")}
              </p>
              <Button variant="ghost" className="secondary-button" onClick={() => void refresh()}>
                <RefreshCw />
                다시 불러오기
              </Button>
            </div>
          )}
          {data.categories.map((c) => {
            const visible = data.items.filter((m) => m.categoryId === c.id);
            return (
              <TabsContent key={c.id} value={c.id}>
                <div className="section-heading">
                  <h1>{c.name}</h1>
                  {visible.length > 0 && <span className="menu-count">{visible.length}</span>}
                </div>
                {!loaded ? (
                  <div className="empty-state" role="status">
                    {error ? (
                      <p>연결 후 메뉴를 확인할 수 있습니다.</p>
                    ) : (
                      <>
                        <LoaderCircle className="spin" />
                        <p>메뉴를 불러오는 중입니다</p>
                      </>
                    )}
                  </div>
                ) : visible.length === 0 ? (
                  <div className="empty-state">
                    <span className="empty-rule" />
                    <p>메뉴를 준비하고 있습니다</p>
                  </div>
                ) : (
                  <div className="menu-grid">
                    {visible.map((item) => (
                      <MenuCard
                        key={`${item.id}:${item.photo ?? "none"}`}
                        item={item}
                      />
                    ))}
                  </div>
                )}
              </TabsContent>
            );
          })}
        </main>
      </Tabs>
      {canEdit && (AdminPanel ? (
        <AdminPanel
          open={admin}
          snapshot={data}
          initialCategoryId={activeCategory.id}
          onClose={() => setAdmin(false)}
          onSaved={applyData}
        />
      ) : admin && (
        <Dialog open onOpenChange={setAdmin}>
          <DialogContent className="install-dialog">
            <DialogTitle>메뉴 관리</DialogTitle>
            <DialogDescription>{adminError || "관리 화면을 준비하고 있습니다."}</DialogDescription>
            {adminError ? (
              <Button onClick={() => setAdminAttempt((attempt) => attempt + 1)}>
                <RefreshCw /> 다시 불러오기
              </Button>
            ) : <LoaderCircle className="spin" aria-label="불러오는 중" />}
          </DialogContent>
        </Dialog>
      ))}
      <Dialog open={install} onOpenChange={setInstall}>
        <DialogContent className="install-dialog">
          <DialogTitle>진심우 메뉴 설치</DialogTitle>
          <DialogDescription>홈 화면에서 메뉴판을 바로 열 수 있습니다.</DialogDescription>
          <ol>
            <li>아이폰·아이패드의 Safari 또는 Chrome에서 이 주소를 엽니다.</li>
            <li>
              공유 버튼을 누른 뒤 <strong>홈 화면에 추가</strong>를 선택합니다.
            </li>
            <li>
              이름을 <strong>진심우 메뉴</strong>로 확인하고 추가합니다.
            </li>
          </ol>
          <p>갤럭시에서는 Chrome 메뉴의 앱 설치를 선택한 뒤, 홈 화면의 진심우 메뉴 아이콘으로 실행하세요. 설치한 앱은 가로 화면으로 표시됩니다.</p>
        </DialogContent>
      </Dialog>
    </div>
  );
}
