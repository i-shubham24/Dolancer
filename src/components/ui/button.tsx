import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/cn";

/**
 * Shared tactile control. Shape and motion stay consistent while the palette
 * supplies the color language.
 */
const buttonVariants = cva(
  cn(
    "inline-flex items-center justify-center gap-2 whitespace-nowrap select-none",
    "font-sans font-bold leading-none tracking-[-0.01em]",
    "rounded-full border border-transparent transition-all duration-200 ease-spring",
    "disabled:pointer-events-none disabled:opacity-45",
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-secondary",
  ),
  {
      variants: {
        variant: {
          primary:
            "bg-primary text-inverse shadow-soft-md hover:bg-primary-hover hover:shadow-soft-lg",
          outline:
            "border-line-card bg-surface text-ink shadow-soft-sm hover:bg-hover hover:shadow-soft-md",
          secondary:
            "bg-secondary text-inverse shadow-soft-md hover:bg-secondary-hover hover:shadow-soft-lg",
          neutral:
            "bg-surface-2 text-ink border border-line-card shadow-soft-sm hover:bg-hover hover:shadow-soft-md",
          dark:
            "bg-ink text-inverse shadow-soft-md hover:shadow-soft-lg",
          ghost:
            "border-transparent bg-transparent text-ink shadow-none hover:bg-surface hover:shadow-soft-sm",
          danger:
            "bg-danger-bg text-danger-ink shadow-soft-sm hover:shadow-soft-md",
        },
        size: {
          sm: "min-h-[44px] px-4 py-2 text-xs",
          md: "min-h-[44px] px-5 py-2.5 text-sm",
          lg: "min-h-[48px] px-7 py-3 text-md",
          icon: "h-11 w-11 rounded-full p-0",
      },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    // Slot forwards the ref to whichever element the child renders (button
    // or anchor). The double cast keeps the typechecker and the linter quiet
    // without an `any`.
    return <Comp ref={ref as unknown as React.Ref<HTMLButtonElement>} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
  }
);
Button.displayName = "Button";

// The variant recipe is exported alongside the component so other surfaces can
// style a link or a Slot child as a button. This is the standard shadcn shape.
// eslint-disable-next-line react-refresh/only-export-components
export { buttonVariants };
