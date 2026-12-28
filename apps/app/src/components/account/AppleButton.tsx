import type { ComponentType } from 'react'

export interface AppleButtonProps { height: number; onPress: () => void }

/** Apple's own button, which only iOS has. */
export const AppleButton: ComponentType<AppleButtonProps> = () => null
