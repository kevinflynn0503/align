<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";

const props = defineProps<{ code: string }>();
const host = ref<HTMLElement | null>(null);
let seq = 0;
let observer: MutationObserver | undefined;

async function draw() {
  const el = host.value;
  if (!el) return;
  const mermaid = (await import("mermaid")).default;
  const dark = document.documentElement.classList.contains("dark");
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    theme: "base",
    fontFamily: "Lexend Variable, system-ui, sans-serif",
    themeVariables: dark
      ? {
          background: "#1c1d1b",
          primaryColor: "#2a2c33",
          primaryTextColor: "#ecebe8",
          primaryBorderColor: "#4c677b",
          lineColor: "#8b9aa6",
          secondaryColor: "#262826",
          tertiaryColor: "#1c1d1b",
        }
      : {
          background: "#f5f4f2",
          primaryColor: "#ffffff",
          primaryTextColor: "#222320",
          primaryBorderColor: "#4c677b",
          lineColor: "#4c677b",
          secondaryColor: "#eceaf9",
          tertiaryColor: "#f5f4f2",
        },
  });
  try {
    const { svg } = await mermaid.render(
      `mmd-${Date.now()}-${seq++}`,
      decodeURIComponent(props.code),
    );
    el.innerHTML = svg;
  } catch {
    el.textContent = decodeURIComponent(props.code);
  }
}

onMounted(() => {
  void draw();
  observer = new MutationObserver(() => void draw());
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
});
onBeforeUnmount(() => observer?.disconnect());
</script>

<template>
  <div ref="host" class="mermaid-diagram" role="img"></div>
</template>
