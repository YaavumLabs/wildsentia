// Disable the OpenUI 1.3 development inspector before the renderer loads. No CDN scripts.
Reflect.set(globalThis, Symbol.for("openui.devtools.autoMount"), true);
