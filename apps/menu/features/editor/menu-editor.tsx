"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Plus,
  Trash2,
  X,
  ClipboardList,
  Check,
  LoaderCircle,
} from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogAction,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { NativeSelect } from "@/components/ui/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { parseCategoryNames, parseBulkMenu, readPrice, validateMenu } from "@/shared/menu.mjs";
import { uploadPhoto } from "@/lib/photo-client";
import { desktopEditHeaders } from "@/shared/edit-device.mjs";
import MenuPhotoField from "./menu-photo-field";
import type { Category, MenuItem, MenuSnapshot } from "@/lib/menu-types";

type DraftItem = Omit<MenuItem, "price"> & { price: string };
type Confirmation = { title: string; description: string; action: () => void; label: string };
function toDraft(data: MenuSnapshot) {
  return data.items.map((item) => ({ ...item, price: String(item.price) }));
}
export default function MenuEditor({
  snapshot,
  initialCategoryId,
  onClose,
  onSaved,
}: {
  snapshot: MenuSnapshot;
  initialCategoryId: string;
  onClose: () => void;
  onSaved: (data: MenuSnapshot) => void;
}) {
  const [base, setBase] = useState(snapshot);
  const [categories, setCategories] = useState<Category[]>(() =>
    structuredClone(snapshot.categories),
  );
  const [items, setItems] = useState<DraftItem[]>(() => toDraft(snapshot));
  const [tab, setTab] = useState("menus");
  const [selected, setSelected] = useState(() =>
    snapshot.categories.some((c) => c.id === initialCategoryId)
      ? initialCategoryId
      : snapshot.categories[0].id,
  );
  const [newNames, setNewNames] = useState("");
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulk, setBulk] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [uploads, setUploads] = useState<Set<string>>(new Set());
  const [photoErrors, setPhotoErrors] = useState<Record<string, string>>({});
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const pending = useRef(new Set<string>());
  const savingRef = useRef(false);
  const mounted = useRef(true);
  const editorPanel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const resize = () => {
      const panel = editorPanel.current;
      if (!panel) return;
      panel.style.setProperty("--editor-viewport-height", `${viewport.height}px`);
      panel.style.setProperty("--editor-viewport-offset", `${viewport.offsetTop}px`);
      panel.dataset.compactViewport = String(viewport.height < 480);
    };
    const frame = requestAnimationFrame(resize);
    viewport.addEventListener("resize", resize);
    viewport.addEventListener("scroll", resize);
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener("resize", resize);
      viewport.removeEventListener("scroll", resize);
    };
  }, []);
  const dirty = useMemo(
    () =>
      JSON.stringify(categories) !== JSON.stringify(base.categories) ||
      JSON.stringify(items) !== JSON.stringify(toDraft(base)),
    [categories, items, base],
  );
  const unfinished = dirty || !!bulk.trim() || !!newNames.trim();
  const busy = saving || uploads.size > 0;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!unfinished && !busy) return;
    const block = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", block);
    return () => window.removeEventListener("beforeunload", block);
  }, [unfinished, busy]);
  function askClose() {
    if (busy) return;
    if (unfinished)
      setConfirmation({
        title: "변경 내용을 취소할까요?",
        description: "아직 반영하지 않은 입력 내용이 사라집니다.",
        label: "변경 취소",
        action: onClose,
      });
    else onClose();
  }
  function updateItem(id: string, patch: Partial<DraftItem>) {
    setItems((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
    setError("");
  }
  function clearPhotoError(id: string) {
    setPhotoErrors((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }
  function addItem() {
    if (items.length >= 500) {
      setError("메뉴는 500개까지 등록할 수 있습니다.");
      return;
    }
    const id = crypto.randomUUID();
    setItems((prev) => [
      ...prev,
      { id, categoryId: selected, name: "", price: "", unit: "", description: "", photo: null },
    ]);
    setError("");
    requestAnimationFrame(() => document.getElementById(`name-${id}`)?.focus());
  }
  function addCategories() {
    try {
      const names = parseCategoryNames(newNames) as string[];
      if (!names.length) throw new Error("카테고리 이름을 입력해 주세요.");
      const next = [...categories, ...names.map((name) => ({ id: crypto.randomUUID(), name }))];
      validateMenu({ categories: next, items: [] });
      setCategories(next);
      setNewNames("");
      setError("");
      toast.success(
        `${names.length}개 카테고리를 추가했습니다. 아래에서 변경 내용을 반영해 주세요.`,
      );
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function addBulk() {
    try {
      const added = parseBulkMenu(bulk, selected) as MenuItem[];
      if (items.length + added.length > 500)
        throw new Error("메뉴는 500개까지 등록할 수 있습니다.");
      validateMenu({ categories, items: added });
      setItems((prev) => [...prev, ...added.map((m) => ({ ...m, price: String(m.price) }))]);
      setBulk("");
      setBulkOpen(false);
      setError("");
      toast.success(
        `${added.length}개 메뉴를 입력했습니다. 사진은 각 메뉴에서 추가할 수 있습니다.`,
      );
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function moveCategory(index: number, direction: number) {
    setCategories((prev) => {
      const next = [...prev];
      [next[index], next[index + direction]] = [next[index + direction], next[index]];
      return next;
    });
  }
  function moveItem(id: string, direction: number) {
    setItems((prev) => {
      const index = prev.findIndex((m) => m.id === id);
      const visible = prev.map((m, i) => ({ m, i })).filter(({ m }) => m.categoryId === selected);
      const n = visible.findIndex(({ m }) => m.id === id);
      const target = visible[n + direction]?.i;
      if (target === undefined) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }
  function deleteCategory(category: Category) {
    if (categories.length === 1) {
      setError("카테고리는 최소 1개가 필요합니다.");
      return;
    }
    const count = items.filter((m) => m.categoryId === category.id).length;
    setConfirmation({
      title: `${category.name || "카테고리"}를 삭제할까요?`,
      description: count
        ? `이 카테고리의 메뉴 ${count}개도 함께 삭제됩니다. 변경 내용을 반영하기 전까지 메뉴판에는 유지됩니다.`
        : "변경 내용을 반영하면 메뉴판에서 삭제됩니다.",
      label: "삭제",
      action: () => {
        setCategories((prev) => prev.filter((c) => c.id !== category.id));
        setItems((prev) => prev.filter((m) => m.categoryId !== category.id));
        if (selected === category.id) setSelected(categories.find((c) => c.id !== category.id)!.id);
      },
    });
  }
  async function choosePhoto(id: string, file: File) {
    if (pending.current.has(id)) return;
    pending.current.add(id);
    setUploads(new Set(pending.current));
    setError("");
    clearPhotoError(id);
    try {
      const photo = await uploadPhoto(file);
      if (mounted.current) updateItem(id, { photo });
    } catch (e) {
      if (mounted.current)
        setPhotoErrors((prev) => ({
          ...prev,
          [id]: (e as Error).message || "사진을 업로드하지 못했습니다. 다시 시도해 주세요.",
        }));
    } finally {
      pending.current.delete(id);
      if (mounted.current) setUploads(new Set(pending.current));
    }
  }
  async function save() {
    if (savingRef.current || pending.current.size) return;
    const failedItem = items.find((item) => photoErrors[item.id]);
    if (failedItem) {
      setSelected(failedItem.categoryId);
      setTab("menus");
      setError(
        `${failedItem.name || "메뉴"} 사진을 다시 선택하거나, 사진 아래에서 ${failedItem.photo ? "기존 사진 유지" : "사진 없이 계속"}를 눌러 주세요.`,
      );
      requestAnimationFrame(() =>
        document.getElementById(`edit-${failedItem.id}`)?.scrollIntoView({ block: "nearest" }),
      );
      return;
    }
    if (newNames.trim() || bulk.trim()) {
      setError("입력 중인 카테고리나 여러 메뉴를 먼저 추가해 주세요.");
      return;
    }
    try {
      const normalized = items.map((item, i) => {
        try {
          return { ...item, price: readPrice(item.price) };
        } catch {
          throw new Error(`${item.name || `${i + 1}번째 메뉴`}: 가격을 숫자로 입력해 주세요.`);
        }
      });
      const data = validateMenu({ categories, items: normalized });
      savingRef.current = true;
      setSaving(true);
      setError("");
      const response = await fetch("/api/menu", {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...desktopEditHeaders() },
        body: JSON.stringify({ ...data, revision: base.revision }),
        signal: AbortSignal.timeout(30000),
      });
      const result = (await response.json()) as MenuSnapshot & { error?: string };
      if (!response.ok) {
        setConflict(response.status === 409);
        throw new Error(result.error || "메뉴를 반영하지 못했습니다.");
      }
      onSaved(result);
      toast.success("메뉴판에 반영했습니다.");
      onClose();
    } catch (e) {
      setError(
        (e as Error).name === "TimeoutError"
          ? "응답을 확인하지 못했습니다. 입력 내용은 유지됩니다. 다시 시도하거나 최신 메뉴를 확인해 주세요."
          : (e as Error).message || "메뉴를 반영하지 못했습니다. 다시 시도해 주세요.",
      );
    } finally {
      savingRef.current = false;
      if (mounted.current) setSaving(false);
    }
  }
  function restart() {
    setConfirmation({
      title: "최신 메뉴를 불러올까요?",
      description: "현재 입력 내용을 취소하고, 다른 기기에서 반영한 최신 메뉴로 다시 시작합니다.",
      label: "최신 메뉴 불러오기",
      action: () => {
        void (async () => {
          try {
            setSaving(true);
            const response = await fetch("/api/menu", {
              cache: "no-store",
              signal: AbortSignal.timeout(15000),
            });
            const data = (await response.json()) as MenuSnapshot & { error?: string };
            if (!response.ok) throw new Error(data.error);
            if (response.headers.get("X-Menu-Offline") === "1")
              throw new Error(
                "인터넷 연결 후 최신 메뉴를 다시 불러와 주세요. 입력 내용은 유지됩니다.",
              );
            setBase(data);
            setCategories(structuredClone(data.categories));
            setItems(toDraft(data));
            setSelected((current) =>
              data.categories.some((c) => c.id === current) ? current : data.categories[0].id,
            );
            setPhotoErrors({});
            setBulk("");
            setNewNames("");
            setConflict(false);
            setError("");
            onSaved(data);
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setSaving(false);
          }
        })();
      },
    });
  }
  const visible = items.filter((item) => item.categoryId === selected);
  return (
    <>
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) askClose();
        }}
      >
        <DialogContent
          className="editor-dialog"
          ref={editorPanel}
          showCloseButton={false}
          onInteractOutside={(event) => event.preventDefault()}
        >
          <header className="editor-header">
            <div>
              <DialogTitle>메뉴판 관리</DialogTitle>
              <DialogDescription>메뉴와 카테고리를 수정한 뒤 반영해 주세요.</DialogDescription>
            </div>
            <Button
              variant="ghost"
              size="icon"
              className="icon-button"
              aria-label="메뉴판 관리 닫기"
              disabled={busy}
              onClick={askClose}
            >
              <X />
            </Button>
          </header>
          <Tabs
            value={tab}
            onValueChange={(value) => {
              setTab(value);
              setError("");
            }}
            className="editor-tabs"
          >
            <TabsList className="editor-tablist">
              <TabsTrigger value="menus">
                메뉴 <span>{items.length}</span>
              </TabsTrigger>
              <TabsTrigger value="categories">
                카테고리 <span>{categories.length}</span>
              </TabsTrigger>
            </TabsList>
            <div className="editor-scroll">
              <fieldset disabled={saving}>
                <TabsContent value="menus">
                  <div className="editor-toolbar">
                    <label className="field category-picker">
                      <span>카테고리</span>
                      <NativeSelect value={selected} onChange={(e) => setSelected(e.target.value)}>
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name || "이름 없음"}
                          </option>
                        ))}
                      </NativeSelect>
                    </label>
                    <div className="toolbar-buttons">
                      <Button
                        className="secondary-button"
                        variant="outline"
                        onClick={() => setBulkOpen(!bulkOpen)}
                      >
                        <ClipboardList />
                        여러 메뉴 붙여넣기
                      </Button>
                      <Button className="primary-button" onClick={addItem}>
                        <Plus />
                        메뉴 추가
                      </Button>
                    </div>
                  </div>
                  <p className="editor-photo-note">
                    모든 메뉴에 사진을 추가하거나 변경할 수 있습니다. 사진은 선택 사항입니다.
                  </p>
                  {bulkOpen && (
                    <section className="bulk-panel">
                      <h3>여러 메뉴 한 번에 입력</h3>
                      <p>
                        한 줄에 메뉴 하나씩 입력하세요. 엑셀에서 복사한 표도 붙여넣을 수 있습니다.
                      </p>
                      <label className="field">
                        <span>메뉴명 | 가격 | 단위 (선택) | 설명 (선택)</span>
                        <Textarea
                          rows={5}
                          value={bulk}
                          onChange={(e) => setBulk(e.target.value)}
                          placeholder={"메뉴명 | 25000 | 150g | 메뉴 설명\n메뉴명 | 8000"}
                        />
                      </label>
                      <Button className="primary-button" onClick={addBulk}>
                        <Plus />
                        목록에 추가
                      </Button>
                    </section>
                  )}
                  {!visible.length && (
                    <div className="editor-empty">
                      <p>등록된 메뉴가 없습니다.</p>
                      <Button variant="outline" className="secondary-button" onClick={addItem}>
                        <Plus />첫 메뉴 추가
                      </Button>
                    </div>
                  )}
                  <div className="edit-items">
                    {visible.map((item, index) => (
                      <article className="edit-item" key={item.id} id={`edit-${item.id}`}>
                        <div className="edit-item-heading">
                          <h3>
                            {String(index + 1).padStart(2, "0")}
                            <span>{item.name || "새 메뉴"}</span>
                          </h3>
                          <div className="item-actions">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="icon-button"
                              disabled={index === 0 || uploads.has(item.id)}
                              aria-label={`${item.name || "메뉴"} 위로 이동`}
                              onClick={() => moveItem(item.id, -1)}
                            >
                              <ArrowUp />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="icon-button"
                              disabled={index === visible.length - 1 || uploads.has(item.id)}
                              aria-label={`${item.name || "메뉴"} 아래로 이동`}
                              onClick={() => moveItem(item.id, 1)}
                            >
                              <ArrowDown />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="icon-button danger"
                              aria-label={`${item.name || "메뉴"} 삭제`}
                              disabled={uploads.has(item.id)}
                              onClick={() =>
                                setConfirmation({
                                  title: `${item.name || "이 메뉴"}를 삭제할까요?`,
                                  description: "변경 내용을 반영하면 메뉴판에서 삭제됩니다.",
                                  label: "삭제",
                                  action: () =>
                                    setItems((prev) => prev.filter((m) => m.id !== item.id)),
                                })
                              }
                            >
                              <Trash2 />
                            </Button>
                          </div>
                        </div>
                        <div className="edit-item-body">
                          <MenuPhotoField
                            name={item.name}
                            photo={item.photo}
                            uploading={uploads.has(item.id)}
                            disabled={saving || uploads.has(item.id)}
                            error={photoErrors[item.id]}
                            onChoose={(file) => void choosePhoto(item.id, file)}
                            onRemove={() => {
                              updateItem(item.id, { photo: null });
                              clearPhotoError(item.id);
                            }}
                            onDismissError={() => {
                              clearPhotoError(item.id);
                              setError("");
                            }}
                          />
                          <div className="item-fields">
                            <label className="field">
                              <span>
                                메뉴명 <b>*</b>
                              </span>
                              <Input
                                id={`name-${item.id}`}
                                maxLength={80}
                                value={item.name}
                                onChange={(e) => updateItem(item.id, { name: e.target.value })}
                                placeholder="메뉴명 입력"
                              />
                            </label>
                            <div className="field-pair">
                              <label className="field">
                                <span>
                                  가격 <b>*</b>
                                </span>
                                <div className="price-input">
                                  <Input
                                    inputMode="numeric"
                                    value={item.price}
                                    maxLength={12}
                                    onChange={(e) =>
                                      updateItem(item.id, {
                                        price: e.target.value.replace(/[^0-9,]/g, ""),
                                      })
                                    }
                                    placeholder="0"
                                  />
                                  <span>원</span>
                                </div>
                              </label>
                              <label className="field">
                                <span>단위</span>
                                <Input
                                  maxLength={40}
                                  value={item.unit}
                                  onChange={(e) => updateItem(item.id, { unit: e.target.value })}
                                  placeholder="예: 150g, 1병"
                                />
                              </label>
                            </div>
                            <label className="field">
                              <span>설명</span>
                              <Textarea
                                maxLength={500}
                                rows={2}
                                value={item.description}
                                onChange={(e) =>
                                  updateItem(item.id, { description: e.target.value })
                                }
                                placeholder="메뉴 설명 (선택)"
                              />
                            </label>
                            <label className="field">
                              <span>카테고리</span>
                              <NativeSelect
                                value={item.categoryId}
                                onChange={(e) =>
                                  updateItem(item.id, { categoryId: e.target.value })
                                }
                              >
                                {categories.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.name || "이름 없음"}
                                  </option>
                                ))}
                              </NativeSelect>
                            </label>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                  {visible.length > 0 && (
                    <Button className="add-row-button" variant="outline" onClick={addItem}>
                      <Plus />
                      메뉴 입력칸 추가
                    </Button>
                  )}
                </TabsContent>
                <TabsContent value="categories">
                  <section className="bulk-panel">
                    <h3>카테고리 추가</h3>
                    <label className="field">
                      <span>여러 개는 줄바꿈 또는 쉼표로 구분하세요.</span>
                      <Textarea
                        value={newNames}
                        onChange={(e) => setNewNames(e.target.value)}
                        rows={3}
                        placeholder={"카테고리 이름\n카테고리 이름"}
                      />
                    </label>
                    <Button className="primary-button" onClick={addCategories}>
                      <Plus />
                      카테고리 추가
                    </Button>
                  </section>
                  <div className="category-edit-list">
                    {categories.map((category, index) => (
                      <div className="category-edit-row" key={category.id}>
                        <span className="category-index">{String(index + 1).padStart(2, "0")}</span>
                        <label className="field">
                          <span className="sr-only">{index + 1}번째 카테고리 이름</span>
                          <Input
                            value={category.name}
                            maxLength={40}
                            onChange={(e) =>
                              setCategories((prev) =>
                                prev.map((c) =>
                                  c.id === category.id ? { ...c, name: e.target.value } : c,
                                ),
                              )
                            }
                          />
                        </label>
                        <span className="category-count">
                          {items.filter((m) => m.categoryId === category.id).length}개
                        </span>
                        <div className="item-actions">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="icon-button"
                            aria-label={`${category.name} 위로 이동`}
                            disabled={index === 0}
                            onClick={() => moveCategory(index, -1)}
                          >
                            <ArrowUp />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="icon-button"
                            aria-label={`${category.name} 아래로 이동`}
                            disabled={index === categories.length - 1}
                            onClick={() => moveCategory(index, 1)}
                          >
                            <ArrowDown />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="icon-button danger"
                            aria-label={`${category.name} 삭제`}
                            disabled={categories.length === 1 || uploads.size > 0}
                            onClick={() => deleteCategory(category)}
                          >
                            <Trash2 />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </TabsContent>
              </fieldset>
            </div>
          </Tabs>
          <div className="editor-bottom">
            {error && (
              <div className="form-error" role="alert">
                <p>{error}</p>
                {conflict && (
                  <Button
                    variant="outline"
                    className="secondary-button"
                    disabled={busy}
                    onClick={restart}
                  >
                    최신 메뉴 불러오기
                  </Button>
                )}
              </div>
            )}
            <div className="editor-savebar">
              <p>
                {uploads.size
                  ? `사진 ${uploads.size}개 저장 중`
                  : `카테고리 ${categories.length}개 · 메뉴 ${items.length}개`}
              </p>
              <Button
                className="primary-button"
                disabled={busy || !dirty}
                onClick={() => void save()}
              >
                {saving ? <LoaderCircle className="spin" /> : <Check />}
                {saving ? "반영 중" : "변경 내용 반영"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={!!confirmation}
        onOpenChange={(open) => {
          if (!open) setConfirmation(null);
        }}
      >
        <AlertDialogContent className="confirm-dialog">
          <AlertDialogTitle>{confirmation?.title}</AlertDialogTitle>
          <AlertDialogDescription>{confirmation?.description}</AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel className="secondary-button">돌아가기</AlertDialogCancel>
            <AlertDialogAction className="primary-button" onClick={() => confirmation?.action()}>
              {confirmation?.label}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
