import React, { useRef, useEffect, useMemo, useState } from "react";
import { useMillerState, type TreeNode } from "./useMillerState";
import { Breadcrumb } from "./Breadcrumb";
import { Column } from "./Column";
import { DetailPanel } from "./DetailPanel";

interface MillerColumnsProps {
  // Pre-built tree from the parent page (avoids id-mismatch rebuilding issues)
  treeData: TreeNode[];
  searchQuery: string;
  onEdit: (node: TreeNode) => void;
  onDelete: (node: TreeNode) => void;
  onAdd: (type: TreeNode["type"], parentId: string, subType?: string) => void;
  onCopyMove: (node: TreeNode, mode: "copy" | "move") => void;
  /** A folder was made a draft or active: the page loads the plan again. */
  onStatusChanged?: () => void;
  openViewers: (node: TreeNode) => void;
  isInstructor: boolean;
  isOwner: boolean;
  isAdmin: boolean;

  // Activation & Student States (passed down to DetailPanel)
  canUseActivations: boolean;
  codesLoading: boolean;
  selectedCode: string;
  setSelectedCode: (val: string) => void;
  selectedStudent: string;
  setSelectedStudent: (val: string) => void;
  studentSearch: string;
  setStudentSearch: (val: string) => void;
  students: any;
  activationTab: "code" | "preactivation";
  setActivationTab: (val: "code" | "preactivation") => void;
  preactivationNumbers: string[];
  setPreactivationNumbers: (val: string[]) => void;
  copiedCode: string | null;
  preactivationResults: any;
  preactivationFileRef: React.RefObject<HTMLInputElement | null>;
  isActivating: boolean;
  isUploadingPreActivation: boolean;
  getCodesForItem: (type: "course" | "chapter" | "department", itemId: number) => any[];
  handleCopyCode: (code: string) => void;
  handleActivate: (itemId: number, itemType: "course" | "chapter") => void;
  handlePreactivationUpload: (itemId: number, itemType: "course" | "chapter" | "category", file?: File) => void;
  clearPreactivationNumbers: () => void;
  onGenerateCodes: (type: "course" | "chapter" | "department", id: string) => void;

  // Hook ref sharing (so parent can access/reset path on search, etc. if needed)
  stateHook?: ReturnType<typeof useMillerState>;
}

export function MillerColumns({
  treeData,
  searchQuery,
  onEdit,
  onDelete,
  onAdd,
  onCopyMove,
  onStatusChanged,
  openViewers,
  isInstructor,
  isOwner,
  isAdmin,

  canUseActivations,
  codesLoading,
  selectedCode,
  setSelectedCode,
  selectedStudent,
  setSelectedStudent,
  studentSearch,
  setStudentSearch,
  students,
  activationTab,
  setActivationTab,
  preactivationNumbers,
  setPreactivationNumbers,
  copiedCode,
  preactivationResults,
  preactivationFileRef,
  isActivating,
  isUploadingPreActivation,
  getCodesForItem,
  handleCopyCode,
  handleActivate,
  handlePreactivationUpload,
  clearPreactivationNumbers,
  onGenerateCodes,
  stateHook,
}: MillerColumnsProps) {
  // Use shared state hook, or hook initialized inside
  const internalHook = useMillerState();
  const { selectedNodes, selectNode, setSelectedNodes } = stateHook || internalHook;

  const containerRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  // The sideways scrollbar sits above the columns (the bottom one is hidden), kept in step both ways.
  const topBarRef = useRef<HTMLDivElement>(null);
  const [scrollWidth, setScrollWidth] = useState(0);
  useEffect(() => {
    const columns = containerRef.current;
    const bar = topBarRef.current;
    if (!columns || !bar) return;
    const measure = () => setScrollWidth(columns.scrollWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(columns);
    Array.from(columns.children).forEach((child) => observer.observe(child));
    // The bar only follows the columns; the columns follow the bar only when someone moves the bar
    // itself (otherwise its echo would cut the smooth scroll to a newly opened column).
    let setOnBar = Number.NaN;
    const fromColumns = () => {
      if (Math.abs(bar.scrollLeft - columns.scrollLeft) > 0.5) { setOnBar = columns.scrollLeft; bar.scrollLeft = columns.scrollLeft; }
    };
    const fromBar = () => {
      if (Math.abs(bar.scrollLeft - setOnBar) < 1) return;
      setOnBar = Number.NaN;
      if (Math.abs(columns.scrollLeft - bar.scrollLeft) > 0.5) columns.scrollLeft = bar.scrollLeft;
    };
    columns.addEventListener("scroll", fromColumns);
    bar.addEventListener("scroll", fromBar);
    return () => { observer.disconnect(); columns.removeEventListener("scroll", fromColumns); bar.removeEventListener("scroll", fromBar); };
  });

  // Smooth scroll to the newly opened column — works correctly in both LTR and RTL.
  // inline: "end" is a logical (not physical) value: the browser resolves it from
  // the document's dir attribute automatically, so no manual RTL check is needed.
  useEffect(() => {
    endRef.current?.scrollIntoView({
      behavior: "smooth",
      inline: "end",    // logical end: right in LTR, left in RTL
      block: "nearest", // prevent unwanted vertical page scroll
    });
  }, [selectedNodes.length]);

  // Generate lists of items for each column level
  // treeData is already filtered by the parent page
  const columnsData = useMemo(() => {
    const columns: { title: string; items: TreeNode[] }[] = [
      { title: "Universities & Centers", items: treeData },
    ];

    selectedNodes.forEach((node) => {
      // Find the live node in the tree so children are always up to date
      const liveNode = findNodeById(treeData, node.id);
      const children = liveNode?.children ?? node.children;
      if (children && children.length > 0) {
        columns.push({
          title: node.name,
          items: children,
        });
      }
    });

    return columns;
  }, [treeData, selectedNodes]);

  // Determine active viewNode for Detail Panel
  const detailPanelNode = useMemo(() => {
    if (selectedNodes.length === 0) return null;
    const lastNode = selectedNodes[selectedNodes.length - 1];

    // Show details for courses, lectures, chapters, notes, or departments
    if (
      lastNode.type === "course" ||
      lastNode.type === "lecture" ||
      lastNode.type === "chapter" ||
      lastNode.type === "note" ||
      lastNode.type === "department"
    ) {
      // Use the live node from the tree so data is always fresh
      return findNodeById(treeData, lastNode.id) ?? lastNode;
    }
    return null;
  }, [selectedNodes, treeData]);

  // Handles item click in a column
  const handleSelectItem = (item: TreeNode, colIndex: number) => {
    selectNode(item, colIndex);
  };

  return (
    <div className="flex flex-col space-y-4 w-full">
      {/* Breadcrumb */}
      <Breadcrumb nodes={selectedNodes} onJump={index => setSelectedNodes(index === null ? [] : selectedNodes.slice(0, index + 1))} />

      {/* Sideways scrollbar, on top */}
      <div ref={topBarRef} className="staff-scroll overflow-x-auto overflow-y-hidden max-w-full" style={{ height: 14, marginBottom: -8, scrollbarGutter: "auto" }} aria-hidden="true">
        <div style={{ width: scrollWidth, height: 1 }} />
      </div>

      {/* Miller Columns Scroll View: the columns fill the screen's height */}
      <div
        ref={containerRef}
        className="scrollbar-hide flex gap-4 overflow-x-auto pb-1 pt-1 px-1 max-w-full items-stretch"
        style={{ height: "calc(100dvh - 356px)", minHeight: 380 }}
      >
        {columnsData.map((col, index) => (
          <Column
            key={`${col.title}-${index}`}
            title={col.title}
            items={col.items}
            selectedId={selectedNodes[index]?.id || null}
            searchQuery={searchQuery}
            onSelectItem={(item) => handleSelectItem(item, index)}
            onEditItem={onEdit}
            onDeleteItem={onDelete}
            onAddItem={onAdd}
            onCopyMove={onCopyMove}
            onStatusChanged={onStatusChanged}
            isInstructor={isInstructor}
          />
        ))}

        {/* Detail Panel at the end */}
        {detailPanelNode && (
          <div className="flex-shrink-0 w-80 flex">
            <DetailPanel
              node={detailPanelNode}
              isOwner={isOwner}
              isAdmin={isAdmin}
              canUseActivations={canUseActivations}
              isInstructor={isInstructor}
              codesLoading={codesLoading}
              selectedCode={selectedCode}
              setSelectedCode={setSelectedCode}
              selectedStudent={selectedStudent}
              setSelectedStudent={setSelectedStudent}
              studentSearch={studentSearch}
              setStudentSearch={setStudentSearch}
              students={students}
              activationTab={activationTab}
              setActivationTab={setActivationTab}
              preactivationNumbers={preactivationNumbers}
              setPreactivationNumbers={setPreactivationNumbers}
              copiedCode={copiedCode}
              preactivationResults={preactivationResults}
              preactivationFileRef={preactivationFileRef}
              isActivating={isActivating}
              isUploadingPreActivation={isUploadingPreActivation}
              getCodesForItem={getCodesForItem}
              handleCopyCode={handleCopyCode}
              handleActivate={handleActivate}
              handlePreactivationUpload={handlePreactivationUpload}
              clearPreactivationNumbers={clearPreactivationNumbers}
              onGenerateCodes={onGenerateCodes}
              onCopyMove={onCopyMove}
              openViewers={openViewers}
              onEdit={onEdit}
              onDelete={onDelete}
              onClose={() => {
                setSelectedNodes((prev) => prev.slice(0, -1));
              }}
            />
          </div>
        )}

        {/* Sentinel: empty element used as the scroll target */}
        <div ref={endRef} className="flex-shrink-0 w-px h-px" aria-hidden="true" />
      </div>
    </div>
  );
}

// Recursively find a node by id in the tree
function findNodeById(nodes: TreeNode[], id: string): TreeNode | null {
  for (const node of nodes) {
    if (node.id === id) return node;
    const found = findNodeById(node.children, id);
    if (found) return found;
  }
  return null;
}

export default MillerColumns;
