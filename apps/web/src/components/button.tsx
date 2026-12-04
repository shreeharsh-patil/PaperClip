import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'

const buttonVariants=cva('button',{variants:{variant:{default:'button-primary',secondary:'',ghost:'button-ghost'},size:{default:'',icon:'icon-button'}},defaultVariants:{variant:'default',size:'default'}})
export const Button=React.forwardRef<HTMLButtonElement,React.ComponentProps<'button'>&VariantProps<typeof buttonVariants>&{asChild?:boolean}>(
  ({className,variant,size,asChild=false,...props},ref)=>{
    const C=asChild?Slot:'button'
    return <C ref={ref} className={twMerge(clsx(buttonVariants({variant,size}),className))} {...props}/>
  }
)
Button.displayName='Button'
