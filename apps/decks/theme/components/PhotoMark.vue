<script setup lang="ts">
// x/y は丸の中心、w/h は丸の大きさ（いずれも写真に対する %）
defineProps<{ marks: { x: number; y: number; w: number; h: number }[] }>();
</script>

<template>
  <div class="photo-mark">
    <div class="photo-mark-frame">
      <slot />
      <span
        v-for="(m, i) in marks"
        :key="i"
        class="photo-mark-ring"
        :style="{ left: `${m.x}%`, top: `${m.y}%`, width: `${m.w}%`, height: `${m.h}%` }"
      />
    </div>
  </div>
</template>

<style scoped>
.photo-mark {
  height: 100%;
  display: flex;
  align-items: center;
}
.photo-mark-frame {
  position: relative;
  width: 100%;
}
.photo-mark-frame :deep(p) {
  margin: 0;
}
.photo-mark-frame :deep(img) {
  display: block;
  width: 100%;
  height: auto;
  margin: 0;
}
.photo-mark-ring {
  position: absolute;
  transform: translate(-50%, -50%);
  border: 12px solid #ffd400;
  border-radius: 50%;
  box-shadow: 0 0 0 4px rgb(0 0 0 / 0.5);
  pointer-events: none;
}
</style>
