<script setup lang="ts">
// Insignia del tipo de archivo (PDF, Word, Excel, CSV) en el listado, el
// detalle y el paso de revisión del asistente.
//
// Es RECTANGULAR (radio secundario) y neutra a propósito: DESIGN.md
// reserva la píldora y los colores de estado a InsigniaEstado, y el tipo
// no es un estado. La señal es el texto; el icono lo acompaña y queda
// oculto al lector de pantalla. Usa los mismos tokens de superficie y
// tinta que el resto de la interfaz, con su variante oscura en main.css,
// así que el contraste es el del texto normal (on-surface sobre
// surface-container) en los dos modos.
import { computed } from 'vue';
import { definicionTipoArchivo, type TipoArchivo } from '@/lib/documentos.config';

const props = defineProps<{ tipo: TipoArchivo | null | undefined; mimeType?: string | null }>();

const definicion = computed(() => definicionTipoArchivo(props.tipo, props.mimeType));
</script>

<template>
  <span
    class="inline-flex items-center gap-1 px-2 py-0.5 rounded-secondary border border-outline bg-surface-container text-on-surface font-label-sm text-label-sm whitespace-nowrap"
    :title="`Archivo ${definicion.etiqueta}`"
  >
    <span aria-hidden="true" class="material-symbols-outlined text-[16px]">{{ definicion.icono }}</span>
    <span class="sr-only">Tipo de archivo:</span>
    {{ definicion.etiqueta }}
  </span>
</template>
