/**
 * Component-local styles for the pet overlay and its settings panel.
 * Every color comes from a DSH theme token so light and dark themes both work.
 */
export const CSS = `
.l2dmate-root {
  position: fixed;
  z-index: 30;
  pointer-events: none;
  color: var(--dsw-alias-label-primary);
  font-family: var(--dsw-font-family, sans-serif);
  line-height: 1.45;
  -webkit-tap-highlight-color: transparent;
}

.l2dmate-root *, .l2dmate-root *::before, .l2dmate-root *::after {
  box-sizing: border-box;
}

.l2dmate-root button, .l2dmate-root input {
  font-family: inherit;
}

.l2dmate-bubble {
  position: absolute;
  left: 50%;
  bottom: calc(100% + 14px);
  z-index: 3;
  max-width: min(260px, calc(100vw - 24px));
  width: max-content;
  padding: 9px 12px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-lg, 16px);
  background: var(--dsw-alias-bg-overlay);
  box-shadow: var(--dsw-shadow-lv2, 0 4px 12px rgba(0, 0, 0, 0.08));
  color: var(--dsw-alias-label-primary);
  font: var(--dsw-font-xs-13, 13px/20px sans-serif);
  text-align: left;
  white-space: normal;
  overflow-wrap: anywhere;
  pointer-events: auto;
  cursor: default;
  transform: translateX(-50%);
  animation: l2dmate-pop 180ms ease-out;
  backdrop-filter: blur(16px);
}

.l2dmate-bubble::after {
  content: '';
  position: absolute;
  left: 50%;
  bottom: -6px;
  width: 10px;
  height: 10px;
  border-right: 1px solid var(--dsw-alias-border-l1);
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-overlay);
  transform: translateX(-50%) rotate(45deg);
}

.l2dmate-bubble[data-placement='bottom'] {
  bottom: auto;
  top: calc(100% + 14px);
}

.l2dmate-bubble[data-placement='bottom']::after {
  top: -6px;
  bottom: auto;
  border-right: none;
  border-bottom: none;
  border-left: 1px solid var(--dsw-alias-border-l1);
  border-top: 1px solid var(--dsw-alias-border-l1);
}

.l2dmate-bubble:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 2px;
}

.l2dmate-surface {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--dsw-radius-panel, 28px);
  pointer-events: auto;
  touch-action: none;
  cursor: grab;
  user-select: none;
  outline: none;
  transition: background 160ms ease;
}

.l2dmate-surface:hover {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 5%, transparent);
}

.l2dmate-surface:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 2px;
}

.l2dmate-surface[data-dragging='true'] {
  cursor: grabbing;
}

.l2dmate-surface[data-disabled='true'] {
  cursor: default;
}

.l2dmate-canvas {
  display: block;
  width: 100%;
  height: 100%;
  pointer-events: none;
  transition: opacity 160ms ease;
}

.l2dmate-loading {
  position: absolute;
  left: 50%;
  bottom: 12px;
  z-index: 2;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 999px;
  background: var(--dsw-alias-bg-overlay);
  box-shadow: var(--dsw-shadow-lv2, 0 4px 12px rgba(0, 0, 0, 0.08));
  color: var(--dsw-alias-label-secondary);
  font: var(--dsw-font-xxs-12, 12px/18px sans-serif);
  white-space: nowrap;
  transform: translateX(-50%);
  pointer-events: none;
  backdrop-filter: blur(16px);
}

.l2dmate-spinner {
  width: 12px;
  height: 12px;
  flex: none;
  border: 2px solid var(--dsw-alias-border-l2);
  border-top-color: var(--dsw-alias-brand-primary);
  border-radius: 50%;
  animation: l2dmate-spin 800ms linear infinite;
}

.l2dmate-error {
  position: absolute;
  inset: 12% 6%;
  z-index: 4;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 14px;
  overflow: auto;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-lg, 16px);
  background: var(--dsw-alias-bg-overlay);
  box-shadow: var(--dsw-shadow-lv2, 0 4px 12px rgba(0, 0, 0, 0.08));
  text-align: center;
  pointer-events: auto;
  animation: l2dmate-pop 180ms ease-out;
  backdrop-filter: blur(16px);
}

.l2dmate-error-icon {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  color: var(--dsw-alias-state-error-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent);
}

.l2dmate-error-title {
  margin: 0;
  font: var(--dsw-font-s-strong-14, 500 14px/22px sans-serif);
  color: var(--dsw-alias-label-primary);
}

.l2dmate-error-detail {
  margin: 0;
  max-width: 100%;
  color: var(--dsw-alias-label-secondary);
  font: var(--dsw-font-xxs-12, 12px/18px sans-serif);
  overflow-wrap: anywhere;
}

.l2dmate-error-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 6px;
  margin-top: 2px;
}

.l2dmate-gear {
  position: absolute;
  top: 4px;
  right: 4px;
  z-index: 5;
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 50%;
  background: var(--dsw-alias-bg-overlay);
  box-shadow: var(--dsw-shadow-lv2, 0 4px 12px rgba(0, 0, 0, 0.08));
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
  pointer-events: auto;
  opacity: 0.82;
  transition: opacity 140ms ease, background 140ms ease, color 140ms ease;
  backdrop-filter: blur(16px);
}

.l2dmate-gear:hover, .l2dmate-gear:focus-visible {
  opacity: 1;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-layer-1);
}

.l2dmate-gear:focus-visible, .l2dmate-btn:focus-visible, .l2dmate-icon-btn:focus-visible,
.l2dmate-model-pick:focus-visible, .l2dmate-model-delete:focus-visible,
.l2dmate-switch:focus-visible, .l2dmate-chip:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 2px;
}

.l2dmate-chip {
  position: fixed;
  right: 24px;
  bottom: 88px;
  z-index: 30;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 36px;
  max-width: calc(100vw - 32px);
  padding: 0 13px 0 10px;
  overflow: hidden;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 999px;
  background: var(--dsw-alias-bg-overlay);
  box-shadow: var(--dsw-shadow-lv2, 0 4px 12px rgba(0, 0, 0, 0.08));
  color: var(--dsw-alias-label-primary);
  font: var(--dsw-font-xs-strong-13, 500 13px/20px sans-serif);
  white-space: nowrap;
  text-overflow: ellipsis;
  cursor: pointer;
  pointer-events: auto;
  backdrop-filter: blur(16px);
}

.l2dmate-chip > span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

@media (max-width: 480px) {
  .l2dmate-chip {
    right: 8px;
    bottom: 80px;
    max-width: calc(100vw - 16px);
  }
}

.l2dmate-chip:hover {
  background: var(--dsw-alias-bg-layer-1);
}

.l2dmate-chip svg {
  color: var(--dsw-alias-brand-primary);
}

.l2dmate-panel {
  position: fixed;
  right: 12px;
  bottom: 12px;
  z-index: 50;
  display: flex;
  flex-direction: column;
  width: min(360px, calc(100vw - 24px));
  max-height: min(640px, calc(100vh - 24px));
  max-height: min(640px, calc(100dvh - 24px));
  overflow: auto;
  overscroll-behavior: contain;
  padding: 16px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-xl, 20px);
  background: var(--dsw-alias-bg-overlay);
  box-shadow: var(--dsw-shadow-lv3, 0 12px 32px rgba(0, 0, 0, 0.16));
  color: var(--dsw-alias-label-primary);
  pointer-events: auto;
  animation: l2dmate-pop 180ms ease-out;
  backdrop-filter: blur(22px);
}

.l2dmate-panel::-webkit-scrollbar {
  width: 8px;
}

.l2dmate-panel::-webkit-scrollbar-thumb {
  border: 2px solid transparent;
  border-radius: 999px;
  background: var(--dsw-alias-scrollbar-bg-l2, var(--dsw-alias-border-l2));
  background-clip: padding-box;
}

.l2dmate-panel-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.l2dmate-panel-title {
  margin: 0;
  font: var(--dsw-font-m-18, 500 16px/28px sans-serif);
  color: var(--dsw-alias-label-primary);
}

.l2dmate-panel-subtitle {
  margin: 2px 0 0;
  color: var(--dsw-alias-label-secondary);
  font: var(--dsw-font-xxs-12, 12px/18px sans-serif);
}

.l2dmate-icon-btn {
  display: grid;
  place-items: center;
  flex: none;
  width: 32px;
  height: 32px;
  padding: 0;
  border: none;
  border-radius: var(--dsw-radius-sm, 8px);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
}

.l2dmate-icon-btn:hover {
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-primary);
}

.l2dmate-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px solid var(--dsw-alias-border-l1);
}

.l2dmate-section-title {
  margin: 0;
  color: var(--dsw-alias-label-secondary);
  font: var(--dsw-font-xxs-strong-12, 500 12px/18px sans-serif);
  letter-spacing: 0.01em;
}

.l2dmate-hint {
  margin: 0;
  color: var(--dsw-alias-label-tertiary);
  font: var(--dsw-font-xxs-12, 12px/18px sans-serif);
}

.l2dmate-model-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.l2dmate-model-row {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  padding: 3px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-md, 12px);
  background: var(--dsw-alias-bg-layer-1);
  transition: border-color 140ms ease, background 140ms ease;
}

.l2dmate-model-row:hover {
  background: var(--dsw-alias-bg-layer-2);
}

.l2dmate-model-row[data-selected='true'] {
  border-color: var(--dsw-alias-border-selected, var(--dsw-alias-brand-primary));
  background: var(--dsw-alias-bg-multi-select, var(--dsw-alias-bg-layer-2));
}

.l2dmate-model-pick {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 9px;
  min-width: 0;
  padding: 6px 7px;
  border: none;
  border-radius: var(--dsw-radius-sm, 8px);
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}

.l2dmate-model-pick:disabled {
  cursor: default;
  opacity: 0.65;
}

.l2dmate-model-face {
  display: grid;
  place-items: center;
  flex: none;
  width: 28px;
  height: 28px;
  border-radius: 9px;
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent);
  color: var(--dsw-alias-brand-primary);
}

.l2dmate-model-face[data-custom='true'] {
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 14%, transparent);
  color: var(--dsw-alias-state-success-primary);
}

.l2dmate-model-text {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.l2dmate-model-name {
  overflow: hidden;
  color: var(--dsw-alias-label-primary);
  font: var(--dsw-font-xs-strong-13, 500 13px/20px sans-serif);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.l2dmate-model-meta {
  overflow: hidden;
  color: var(--dsw-alias-label-tertiary);
  font: var(--dsw-font-xxxs-11, 11px/14px sans-serif);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.l2dmate-model-check {
  flex: none;
  margin-left: auto;
  color: var(--dsw-alias-brand-primary);
}

.l2dmate-model-delete {
  flex: none;
  height: 28px;
  padding: 0 8px;
  border: none;
  border-radius: var(--dsw-radius-sm, 8px);
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  font: var(--dsw-font-xxs-12, 12px/18px sans-serif);
  cursor: pointer;
}

.l2dmate-model-delete:hover {
  background: var(--dsw-alias-interactive-bg-hover-danger, var(--dsw-alias-interactive-bg-hover));
  color: var(--dsw-alias-state-error-primary);
}

.l2dmate-model-delete[data-confirm='true'] {
  color: var(--dsw-alias-state-error-primary);
  font-weight: 500;
}

.l2dmate-import-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.l2dmate-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 32px;
  padding: 5px 12px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-sm, 8px);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font: var(--dsw-font-xxs-strong-12, 500 12px/18px sans-serif);
  cursor: pointer;
  transition: background 140ms ease, border-color 140ms ease, color 140ms ease;
}

.l2dmate-btn:hover {
  background: var(--dsw-alias-interactive-bg-hover);
}

.l2dmate-btn:disabled {
  cursor: default;
  opacity: 0.55;
}

.l2dmate-btn[data-variant='primary'] {
  border-color: transparent;
  background: var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary));
  color: var(--dsw-alias-label-on-color, #fff);
}

.l2dmate-btn[data-variant='primary']:hover {
  background: var(--dsw-alias-button-primary-hover, var(--dsw-alias-brand-primary));
}

.l2dmate-btn[data-variant='danger'] {
  border-color: transparent;
  background: transparent;
  color: var(--dsw-alias-state-error-primary);
}

.l2dmate-btn[data-variant='danger']:hover {
  background: var(--dsw-alias-interactive-bg-hover-danger, var(--dsw-alias-interactive-bg-hover));
}

.l2dmate-btn[data-variant='ghost'] {
  border-color: transparent;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
}

.l2dmate-btn[data-variant='ghost']:hover {
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-primary);
}

.l2dmate-import-row .l2dmate-btn {
  flex: 1 1 120px;
}

.l2dmate-drop {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 44px;
  padding: 8px 10px;
  border: 1px dashed var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-md, 12px);
  color: var(--dsw-alias-label-tertiary);
  font: var(--dsw-font-xxs-12, 12px/18px sans-serif);
  text-align: center;
  transition: border-color 140ms ease, background 140ms ease, color 140ms ease;
}

.l2dmate-drop[data-active='true'] {
  border-color: var(--dsw-alias-brand-primary);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent);
  color: var(--dsw-alias-label-primary);
}

.l2dmate-feedback {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 0;
  padding: 7px 9px;
  border-radius: var(--dsw-radius-sm, 8px);
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font: var(--dsw-font-xxs-12, 12px/18px sans-serif);
  overflow-wrap: anywhere;
}

.l2dmate-feedback[data-tone='error'] {
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent);
  color: var(--dsw-alias-label-primary);
}

.l2dmate-feedback[data-tone='success'] {
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent);
  color: var(--dsw-alias-label-primary);
}

.l2dmate-feedback strong {
  font-weight: 500;
}

.l2dmate-feedback-detail {
  display: block;
  color: var(--dsw-alias-label-secondary);
  font-weight: 400;
}

.l2dmate-details {
  margin-top: 4px;
  color: var(--dsw-alias-label-secondary);
  font: var(--dsw-font-xxs-12, 12px/18px sans-serif);
}

.l2dmate-details > summary {
  width: fit-content;
  color: var(--dsw-alias-label-tertiary);
  cursor: pointer;
}

.l2dmate-details > summary:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 2px;
  border-radius: var(--dsw-radius-xs, 4px);
}

.l2dmate-details .l2dmate-error-detail {
  margin-top: 4px;
}

.l2dmate-slider-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.l2dmate-slider-label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  color: var(--dsw-alias-label-primary);
  font: var(--dsw-font-xxs-12, 12px/18px sans-serif);
}

.l2dmate-slider-value {
  color: var(--dsw-alias-label-secondary);
  font-variant-numeric: tabular-nums;
}

.l2dmate-range {
  width: 100%;
  height: 20px;
  margin: 0;
  accent-color: var(--dsw-alias-brand-primary);
  cursor: pointer;
}

.l2dmate-toggle-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 32px;
  color: var(--dsw-alias-label-primary);
  font: var(--dsw-font-xxs-12, 12px/18px sans-serif);
  cursor: pointer;
}

.l2dmate-switch {
  position: relative;
  flex: none;
  width: 36px;
  height: 20px;
  padding: 0;
  border: none;
  border-radius: 999px;
  background: var(--dsw-alias-border-l2);
  cursor: pointer;
  transition: background 160ms ease;
}

.l2dmate-switch::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--dsw-alias-bg-base);
  box-shadow: var(--dsw-shadow-lv1, 0 2px 4px rgba(0, 0, 0, 0.12));
  transition: transform 160ms ease;
}

.l2dmate-switch[aria-checked='true'] {
  background: var(--dsw-alias-brand-primary);
}

.l2dmate-switch[aria-checked='true']::after {
  transform: translateX(16px);
  background: var(--dsw-alias-label-on-color, #fff);
}

.l2dmate-actions-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.l2dmate-about {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.l2dmate-about p {
  margin: 0;
  color: var(--dsw-alias-label-secondary);
  font: var(--dsw-font-xxs-12, 12px/18px sans-serif);
}

.l2dmate-about .l2dmate-credits {
  color: var(--dsw-alias-label-tertiary);
  font-size: 11px;
  line-height: 16px;
}

.l2dmate-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

@keyframes l2dmate-pop {
  from { opacity: 0; transform: translateX(-50%) translateY(4px) scale(0.98); }
  to { opacity: 1; transform: translateX(-50%) translateY(0) scale(1); }
}

.l2dmate-panel, .l2dmate-chip, .l2dmate-error, .l2dmate-gear {
  animation-name: l2dmate-fade;
}

@keyframes l2dmate-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes l2dmate-spin {
  to { transform: rotate(360deg); }
}

@media (prefers-reduced-motion: reduce) {
  .l2dmate-root *, .l2dmate-root *::before, .l2dmate-root *::after, .l2dmate-chip {
    animation-duration: 0.001ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.001ms !important;
  }
  .l2dmate-spinner {
    animation: none;
    border-top-color: var(--dsw-alias-brand-primary);
  }
}
`
