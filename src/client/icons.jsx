/** Small original stroke icons used by the pet overlay and settings panel. */
import * as React from 'react'

function Icon({ children, size = 16, strokeWidth = 1.8, ...rest }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  )
}

export function SettingsIcon({ size = 16 }) {
  return (
    <Icon size={size}>
      <path d="M4 7h8M16 7h4M4 17h4M12 17h8" />
      <circle cx="14" cy="7" r="2.2" />
      <circle cx="10" cy="17" r="2.2" />
    </Icon>
  )
}

export function CloseIcon({ size = 16 }) {
  return (
    <Icon size={size}>
      <path d="M6 6l12 12M18 6L6 18" />
    </Icon>
  )
}

export function CheckIcon({ size = 15 }) {
  return (
    <Icon size={size} strokeWidth={2.1}>
      <path d="M5 12.5l4.2 4.2L19 7" />
    </Icon>
  )
}

export function AlertIcon({ size = 16 }) {
  return (
    <Icon size={size}>
      <path d="M12 4.5l8.2 14.2H3.8L12 4.5z" />
      <path d="M12 9.5v4.2M12 16.6v.1" />
    </Icon>
  )
}

export function FolderIcon({ size = 15 }) {
  return (
    <Icon size={size}>
      <path d="M3.5 7.5a2 2 0 0 1 2-2h4l1.8 2h7.2a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-9z" />
    </Icon>
  )
}

export function ArchiveIcon({ size = 15 }) {
  return (
    <Icon size={size}>
      <rect x="3.5" y="5" width="17" height="4.2" rx="1.2" />
      <path d="M5 9.2v8.6a1.2 1.2 0 0 0 1.2 1.2h11.6a1.2 1.2 0 0 0 1.2-1.2V9.2" />
      <path d="M10 13h4" />
    </Icon>
  )
}

export function RefreshIcon({ size = 14 }) {
  return (
    <Icon size={size}>
      <path d="M19 8.5A7.6 7.6 0 0 0 5.2 8M5 15.5A7.6 7.6 0 0 0 18.8 16" />
      <path d="M19 4.5v4h-4M5 19.5v-4h4" />
    </Icon>
  )
}

export function TrashIcon({ size = 14 }) {
  return (
    <Icon size={size}>
      <path d="M4.5 7h15M9 7V4.8h6V7M6.5 7l.8 12.2h9.4L17.5 7M10 10.5v5M14 10.5v5" />
    </Icon>
  )
}

export function PetFaceIcon({ size = 20 }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M5.2 10.2 4.4 5.8c-.1-.7.6-1.2 1.2-.9l4 2.2a8.6 8.6 0 0 1 4.8 0l4-2.2c.6-.3 1.3.2 1.2.9l-.8 4.4a7.6 7.6 0 0 1 1.7 4.8c0 4-3.6 6.5-8.5 6.5S4 19 4 15a7.6 7.6 0 0 1 1.2-4.8Z"
        fill="currentColor"
        opacity="0.18"
      />
      <path
        d="M5.2 10.2 4.4 5.8c-.1-.7.6-1.2 1.2-.9l4 2.2a8.6 8.6 0 0 1 4.8 0l4-2.2c.6-.3 1.3.2 1.2.9l-.8 4.4a7.6 7.6 0 0 1 1.7 4.8c0 4-3.6 6.5-8.5 6.5S4 19 4 15a7.6 7.6 0 0 1 1.2-4.8Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <circle cx="9.2" cy="13.4" r="1.15" fill="currentColor" />
      <circle cx="14.8" cy="13.4" r="1.15" fill="currentColor" />
      <path d="M10.4 16.4c.9.8 2.3.8 3.2 0" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}
