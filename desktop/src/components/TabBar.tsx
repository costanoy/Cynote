import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { TabData } from "../types";
import { ChevronDownIcon, CloseIcon, GripIcon, PlusIcon } from "../icons";

type Props = {
  tabs: TabData[];
  /** Notes kept here without a tab, listed under the open ones. */
  shelf: TabData[];
  onOpenShelved: (id: string) => void;
  activeTab: number;
  tabsMenuOpen: boolean;
  onSelect: (i: number) => void;
  onClose: (i: number) => void;
  onReorder: (from: number, to: number) => void;
  onAdd: () => void;
  onToggleMenu: () => void;
  onCloseMenu: () => void;
  onRename: (i: number, title: string) => void;
  isDirty: (tab: TabData) => boolean;
};

export function TabBar({
  tabs,
  shelf,
  onOpenShelved,
  activeTab,
  tabsMenuOpen,
  onSelect,
  onClose,
  onReorder,
  onAdd,
  onToggleMenu,
  onCloseMenu,
  onRename,
  isDirty,
}: Props) {
  const rowRef = useRef<HTMLDivElement>(null);
  const isPanning = useRef(false);
  const panMoved = useRef(false);
  const panStartX = useRef(0);
  const lastPanX = useRef(0);
  const prevCount = useRef(tabs.length);
  const [renamingIndex, setRenamingIndex] = useState<number | null>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
  // Which tab the grip is currently dragging, if any - used only to dim it a
  // little for feedback while the drag is in progress.
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  // The buttons follow the last tab, so the menu opens under its button rather
  // than at a fixed corner: hanging right from it when there is room, else
  // hanging left so it never runs past the window edge.
  const [menuAnchor, setMenuAnchor] = useState<{ left: number } | { right: number } | null>(null);

  useLayoutEffect(() => {
    if (!tabsMenuOpen || !barRef.current || !menuButtonRef.current) return;
    const bar = barRef.current.getBoundingClientRect();
    const btn = menuButtonRef.current.getBoundingClientRect();
    const menuWidth = 220;
    if (btn.left - bar.left + menuWidth <= bar.width - 12) setMenuAnchor({ left: btn.left - bar.left });
    else setMenuAnchor({ right: Math.max(12, bar.right - btn.right) });
  }, [tabsMenuOpen]);

  useEffect(() => {
    if (tabs.length > prevCount.current && rowRef.current) {
      rowRef.current.scrollLeft = rowRef.current.scrollWidth;
    }
    prevCount.current = tabs.length;
  }, [tabs.length]);

  // The tab being shown is always in view: picked from the menu, reached
  // with Ctrl+Tab or opened from "Outras notas", the row scrolls to it.
  useEffect(() => {
    const row = rowRef.current;
    const tab = row?.children[activeTab] as HTMLElement | undefined;
    if (!row || !tab) return;
    const left = tab.getBoundingClientRect().left - row.getBoundingClientRect().left + row.scrollLeft;
    const right = left + tab.offsetWidth;
    if (left < row.scrollLeft) row.scrollLeft = left;
    else if (right > row.scrollLeft + row.clientWidth) row.scrollLeft = right - row.clientWidth;
  }, [activeTab, tabs.length]);

  useEffect(() => {
    if (renamingIndex !== null) {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    }
  }, [renamingIndex]);

  // Dragging the row pans it. The move and release are listened for on the
  // window, so the pan keeps going when the pointer leaves the app while the
  // button is still down, and ends wherever the button comes up.
  const onRowDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    isPanning.current = true;
    panMoved.current = false;
    panStartX.current = e.clientX;
    lastPanX.current = e.clientX;
    // Scrolls by the *incremental* mouse delta each move, against whatever
    // scrollLeft actually is right now - not a fixed "scrollLeft at mousedown
    // minus total delta" baseline. That baseline goes stale the instant the
    // browser clamps scrollLeft at either end, so dragging further in the same
    // direction keeps computing a target past the clamp; reversing direction
    // then has to "use up" that whole overshoot before the row visibly moves
    // again, which is the sticking/dead-zone feeling at the ends.
    const onMove = (ev: MouseEvent) => {
      if (!isPanning.current || !rowRef.current) return;
      if (Math.abs(ev.clientX - panStartX.current) > 4) panMoved.current = true;
      rowRef.current.scrollLeft -= ev.clientX - lastPanX.current;
      lastPanX.current = ev.clientX;
    };
    const onUp = () => {
      isPanning.current = false;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      window.removeEventListener("blur", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    window.addEventListener("blur", onUp);
  };

  // The mouse wheel scrolls the row sideways (Ctrl+wheel stays the zoom).
  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || row.scrollWidth <= row.clientWidth) return;
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (delta === 0) return;
      e.preventDefault();
      row.scrollLeft += e.deltaMode === 1 ? delta * 40 : delta;
    };
    row.addEventListener("wheel", onWheel, { passive: false });
    return () => row.removeEventListener("wheel", onWheel);
  }, []);

  const select = (i: number) => {
    if (panMoved.current) {
      panMoved.current = false;
      return;
    }
    onSelect(i);
  };

  const commitRename = (i: number, value: string) => {
    setRenamingIndex(null);
    const title = value.trim();
    if (title) onRename(i, title);
  };

  // Reordering by hand instead of native HTML5 drag-and-drop, which turned
  // out unreliable inside WebView2 (kept fighting the row's own pan-to-scroll
  // handler no matter how the two were kept from triggering together). This
  // mirrors the plain mousedown/mousemove/mouseup approach DraggableSketch
  // already uses elsewhere in the app - full control, no browser DnD quirks.
  // Reorders live as the pointer crosses into a neighboring tab's slot,
  // rather than only on drop.
  const onGripMouseDown = (e: React.MouseEvent, startIndex: number) => {
    e.preventDefault();
    e.stopPropagation();
    let from = startIndex;
    setDraggingIndex(from);

    const onMove = (ev: MouseEvent) => {
      const row = rowRef.current;
      if (!row) return;
      const tabEls = Array.from(row.querySelectorAll<HTMLElement>(".tab"));
      let over = from;
      for (let idx = 0; idx < tabEls.length; idx++) {
        const r = tabEls[idx].getBoundingClientRect();
        if (ev.clientX >= r.left && ev.clientX < r.right) {
          over = idx;
          break;
        }
      }
      if (over !== from) {
        onReorder(from, over);
        from = over;
        setDraggingIndex(over);
      }
    };
    const onUp = () => {
      setDraggingIndex(null);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  return (
    <div className="tab-bar" ref={barRef}>
      <div
        className="tab-row"
        ref={rowRef}
        onMouseDown={onRowDown}
      >
        {tabs.map((tab, i) => {
          const renaming = renamingIndex === i;
          return (
            <div
              key={tab.id}
              className={
                "tab" +
                (i === activeTab ? " active" : "") +
                (i === draggingIndex ? " dragging" : "") +
                (renaming ? " renaming" : "")
              }
              title={tab.title}
              onClick={() => select(i)}
              onDoubleClick={() => setRenamingIndex(i)}
              onMouseDown={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  onClose(i);
                }
              }}
            >
              <span
                className="tab-move"
                onMouseDown={(e) => onGripMouseDown(e, i)}
                title="Arraste para reordenar"
              >
                <GripIcon />
              </span>
              {renaming ? (
                <input
                  ref={renameInputRef}
                  className="tab-rename-input"
                  defaultValue={tab.title}
                  onClick={(e) => e.stopPropagation()}
                  onMouseDown={(e) => e.stopPropagation()}
                  onBlur={(e) => commitRename(i, e.currentTarget.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitRename(i, e.currentTarget.value);
                    else if (e.key === "Escape") setRenamingIndex(null);
                  }}
                />
              ) : (
                <span className="tab-label">{tab.title}</span>
              )}
              {!renaming && isDirty(tab) && <span className="tab-dirty-dot" title="Alterações não salvas" />}
              <button
                className="tab-close"
                title="Fechar nota (Ctrl+W)"
                onClick={(e) => {
                  e.stopPropagation();
                  onClose(i);
                }}
              >
                <CloseIcon size={14} />
              </button>
            </div>
          );
        })}
      </div>
      <div className="tab-bar-actions">
        <button className="icon-btn small" onClick={onAdd} title="Nova nota (Ctrl+N)">
          <PlusIcon />
        </button>
        <button
          ref={menuButtonRef}
          className={"icon-btn small" + (tabsMenuOpen ? " active" : "")}
          onClick={onToggleMenu}
          title="Notas abertas"
        >
          <ChevronDownIcon />
        </button>
      </div>
      {tabsMenuOpen && (
        <>
          <div className="menu-backdrop" onClick={onCloseMenu} />
          <div
            className="menu tabs-menu"
            style={menuAnchor ?? undefined}
          >
            <div className="menu-heading">Notas abertas</div>
            {tabs.map((tab, i) => (
              <button
                key={tab.id}
                className={"menu-item" + (i === activeTab ? " current" : "")}
                onClick={() => {
                  onSelect(i);
                  onCloseMenu();
                }}
              >
                <span className="menu-item-label">{tab.title}</span>
                {isDirty(tab) && <span className="tab-dirty-dot" title="Alterações não salvas" />}
                {tab.favorite && <span className="menu-fav" title="Favorita" />}
              </button>
            ))}
            {shelf.length > 0 && (
              <>
                <div className="menu-sep" />
                <div className="menu-heading">Outras notas</div>
                {[...shelf]
                  .sort((a, b) => b.updatedAt - a.updatedAt)
                  .map((note) => (
                    <button
                      key={note.id}
                      className="menu-item"
                      title="Abrir numa guia"
                      onClick={() => onOpenShelved(note.id)}
                    >
                      <span className="menu-item-label">{note.title.trim() || "Sem título"}</span>
                      {note.favorite && <span className="menu-fav" title="Favorita" />}
                    </button>
                  ))}
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}
