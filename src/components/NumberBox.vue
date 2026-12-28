<script setup lang="ts">
// A number box with arrows big enough to click (LazyTrader 2): the browser's own spin buttons are
// a few pixels high in the overlay. The arrows step the value without taking the keyboard from
// the game. A click in the box selects its number: what is typed replaces it ("25" → type "80").
const props = defineProps<{
  value?: number;
  step?: number;
  min?: number;
  max?: number;
  /** Where an empty box starts from when stepped (the item's own value…). */
  from?: number;
  placeholder?: string;
  title?: string;
}>();
const emit = defineEmits<{ change: [value: string]; enter: [] }>();

/** Enter: the value taken, the keyboard given back to the game, then what Enter does (a search). */
function onEnter(e: KeyboardEvent) {
  const box = e.target as HTMLInputElement;
  emit("change", box.value);
  box.blur();
  emit("enter");
}

/**
 * The first click in the box: focus it with its whole number selected. Done by hand, since the
 * click's own mouse up would otherwise put the caret back where it landed. A click in a box that
 * already has the focus places the caret as usual.
 */
function selectAll(e: MouseEvent) {
  const box = e.target as HTMLInputElement;
  if (document.activeElement === box) return;
  e.preventDefault();
  box.focus();
  box.select();
}

function stepBy(direction: 1 | -1) {
  const step = props.step ?? 1;
  const start = props.value ?? props.from ?? props.min ?? 0;
  let next = start + direction * step;
  if (props.min !== undefined) next = Math.max(props.min, next);
  if (props.max !== undefined) next = Math.min(props.max, next);
  // The step's decimals only: 0.1 + 0.2 shows as 0.3.
  const decimals = (String(step).split(".")[1] ?? "").length;
  emit("change", next.toFixed(decimals));
}
</script>

<template>
  <span class="number-box" @click.stop>
    <input
      type="number"
      :step="step ?? 1"
      :min="min"
      :max="max"
      :value="value"
      :placeholder="placeholder"
      :title="title"
      @mousedown="selectAll"
      @keydown.enter.prevent="onEnter"
      @change="emit('change', ($event.target as HTMLInputElement).value)"
    />
    <span class="arrows">
      <button type="button" tabindex="-1" aria-label="+" @pointerdown.prevent @click.stop.prevent="stepBy(1)">▲</button>
      <button type="button" tabindex="-1" aria-label="−" @pointerdown.prevent @click.stop.prevent="stepBy(-1)">▼</button>
    </span>
  </span>
</template>

<style scoped>
.number-box {
  display: inline-flex;
  align-items: stretch;
  background: var(--field);
  border: 1px solid var(--line);
  border-radius: 3px;
  overflow: hidden;
}
.number-box:focus-within { border-color: var(--line2); }
input {
  width: 100%;
  min-width: 0;
  background: transparent;
  color: var(--text);
  border: 0;
  padding: 0.1rem 0.25rem;
  font: inherit;
  text-align: right;
  -moz-appearance: textfield;
}
input:focus { outline: none; }
input::placeholder { color: var(--muted); }
input::-webkit-inner-spin-button,
input::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
.arrows { display: flex; flex-direction: column; flex: none; border-left: 1px solid var(--line); }
.arrows button {
  flex: 1;
  width: 1.15rem;
  padding: 0;
  border: 0;
  background: var(--raised);
  color: var(--muted);
  font-size: 0.55rem;
  line-height: 1;
  cursor: pointer;
}
.arrows button + button { border-top: 1px solid var(--line); }
.arrows button:hover { background: var(--btn-hover); color: var(--accent); }
.arrows button:active { background: var(--btn-hover); }
</style>
