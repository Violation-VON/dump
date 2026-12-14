import { Crepe } from "@milkdown/crepe";
import { MATH_OPTIONS } from "./wiki-math.ts";
import "@milkdown/crepe/theme/common/style.css";
import "@milkdown/crepe/theme/frame.css";

export { editorViewCtx, editorViewOptionsCtx } from "@milkdown/kit/core";
export { Plugin, TextSelection } from "@milkdown/kit/prose/state";
export { $prose } from "@milkdown/kit/utils";

export function createCrepe(root: HTMLElement, value: string, text: string) {
  return new Crepe({
    root,
    defaultValue: value,
    features: {
      [Crepe.Feature.ImageBlock]: false,
      [Crepe.Feature.Latex]: true,
      [Crepe.Feature.CodeMirror]: true,
    },
    featureConfigs: {
      [Crepe.Feature.Latex]: { katexOptions: MATH_OPTIONS },
      [Crepe.Feature.Placeholder]: { mode: "doc", text },
      [Crepe.Feature.BlockEdit]: {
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
      },
    },
  });
}
