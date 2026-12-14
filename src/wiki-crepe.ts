import { CrepeBuilder } from "@milkdown/crepe/builder";
import { blockEdit } from "@milkdown/crepe/feature/block-edit";
import { codeMirror } from "@milkdown/crepe/feature/code-mirror";
import { cursor } from "@milkdown/crepe/feature/cursor";
import { latex } from "@milkdown/crepe/feature/latex";
import { linkTooltip } from "@milkdown/crepe/feature/link-tooltip";
import { listItem } from "@milkdown/crepe/feature/list-item";
import { placeholder } from "@milkdown/crepe/feature/placeholder";
import { table } from "@milkdown/crepe/feature/table";
import { toolbar } from "@milkdown/crepe/feature/toolbar";
import { MATH_OPTIONS } from "./wiki-math.ts";
import "@milkdown/crepe/theme/common/style.css";
import "@milkdown/crepe/theme/frame.css";

export { editorViewCtx, editorViewOptionsCtx } from "@milkdown/kit/core";
export { Plugin, TextSelection } from "@milkdown/kit/prose/state";
export { $prose } from "@milkdown/kit/utils";

export function createCrepe(root: HTMLElement, value: string, text: string) {
  return new CrepeBuilder({ root, defaultValue: value })
    .addFeature(cursor)
    .addFeature(listItem)
    .addFeature(linkTooltip)
    .addFeature(blockEdit, {
      textGroup: {
        h1: null,
        h2: null,
        h3: null,
        h4: null,
        h5: null,
        h6: null,
      },
      blockHandle: { getOffset: () => 2 },
      advancedGroup: { image: null },
      listGroup: { taskList: null },
    })
    .addFeature(placeholder, { mode: "doc", text })
    .addFeature(toolbar)
    .addFeature(codeMirror)
    .addFeature(table)
    .addFeature(latex, { katexOptions: MATH_OPTIONS });
}
