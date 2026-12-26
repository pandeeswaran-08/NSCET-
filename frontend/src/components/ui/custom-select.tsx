import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

interface CustomSelectProps {
  value: string;
  onChange: (value: string) => void;
  options?: SelectOption[];
  children?: React.ReactNode;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  menuClassName?: string;
  size?: "sm" | "md";
  dropUp?: boolean;
  ariaLabel?: string;
}

/** Extracts { value, label, disabled } items from <option> JSX children */
function extractOptions(children: React.ReactNode): SelectOption[] {
  const out: SelectOption[] = [];
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;
    if (child.type === "option") {
      const props = child.props as {
        value?: string | number;
        disabled?: boolean;
        children?: React.ReactNode;
      };
      const label =
        typeof props.children === "string"
          ? props.children
          : Array.isArray(props.children)
            ? props.children.join("")
            : String(props.children ?? props.value ?? "");
      out.push({
        value: props.value !== undefined ? String(props.value) : label,
        label,
        disabled: Boolean(props.disabled),
      });
    } else if (child.type === React.Fragment) {
      const props = child.props as { children?: React.ReactNode };
      out.push(...extractOptions(props.children));
    }
  });
  return out;
}

export function CustomSelect({
  value,
  onChange,
  options,
  children,
  placeholder = "Select...",
  disabled = false,
  className,
  menuClassName,
  size = "sm",
  dropUp = false,
  ariaLabel,
}: CustomSelectProps) {
  const [open, setOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(-1);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const items = useMemo<SelectOption[]>(
    () => (options ? options : extractOptions(children)),
    [options, children],
  );

  const selected = useMemo(
    () => items.find((item) => item.value === String(value)),
    [items, value],
  );

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [open]);

  // Keep highlighted option aligned when opening
  useEffect(() => {
    if (!open) return;
    const idx = items.findIndex((item) => item.value === String(value));
    setHighlightIdx(idx >= 0 ? idx : 0);
  }, [open, items, value]);

  // Scroll highlighted option into view
  useEffect(() => {
    if (!open || highlightIdx < 0 || !listRef.current) return;
    const el = listRef.current.children[highlightIdx] as HTMLElement | undefined;
    el?.scrollIntoView({ block: "nearest" });
  }, [open, highlightIdx]);

  const handleSelect = (opt: SelectOption) => {
    if (opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }

    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightIdx((i) => Math.min(items.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightIdx((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      const target = items[highlightIdx];
      if (target) handleSelect(target);
    }
  };

  return (
    <div ref={rootRef} className={cn("relative inline-block", className)}>
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => !disabled && setOpen((p) => !p)}
        onKeyDown={handleKeyDown}
        className={cn(
          "w-full inline-flex items-center justify-between gap-2 rounded-xl border bg-surface text-text font-medium transition-all cursor-pointer select-none",
          "hover:border-primary/45 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary-soft",
          open ? "border-primary ring-2 ring-primary-soft" : "border-v-border",
          disabled && "opacity-55 cursor-not-allowed",
          size === "sm" ? "h-8 px-3 text-xs" : "h-9 px-3.5 text-sm",
        )}
      >
        <span className={cn("truncate", !selected && "text-text-faint")}>
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown
          className={cn(
            "w-3.5 h-3.5 shrink-0 transition-transform duration-200",
            open ? "rotate-180 text-primary" : "text-text-muted",
          )}
          strokeWidth={2}
        />
      </button>

      {open && (
        <div
          ref={listRef}
          role="listbox"
          className={cn(
            "absolute left-0 z-50 min-w-full w-max max-w-[280px] max-h-60 overflow-y-auto",
            dropUp ? "bottom-full mb-1.5" : "top-full mt-1.5",
            "rounded-xl border border-v-border bg-surface p-1 shadow-[0_12px_32px_rgba(10,31,28,0.12)]",
            "animate-in fade-in duration-100",
            menuClassName,
          )}
        >
          {items.length === 0 ? (
            <div className="px-3 py-2 text-xs text-text-faint">No options</div>
          ) : (
            items.map((opt, idx) => {
              const isSelected = opt.value === String(value);
              const isHighlighted = idx === highlightIdx;
              return (
                <button
                  key={`${opt.value}-${idx}`}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  disabled={opt.disabled}
                  onMouseEnter={() => setHighlightIdx(idx)}
                  onClick={() => handleSelect(opt)}
                  className={cn(
                    "w-full flex items-center justify-between gap-2.5 px-2.5 py-1.5 rounded-lg text-xs text-left transition-colors cursor-pointer",
                    isSelected
                      ? "bg-primary-soft text-primary font-semibold"
                      : isHighlighted
                        ? "bg-bg-page text-text"
                        : "text-text hover:bg-bg-page",
                    opt.disabled && "opacity-45 cursor-not-allowed",
                  )}
                >
                  <span className="truncate">{opt.label}</span>
                  {isSelected && (
                    <Check className="w-3.5 h-3.5 text-primary shrink-0" strokeWidth={2.25} />
                  )}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
