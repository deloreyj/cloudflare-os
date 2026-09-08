import { Button as KumoButton } from "@cloudflare/kumo/components/button";
import type { ComponentProps } from "react";

export function Button({ variant = "primary", className = "", ...props }: ComponentProps<typeof KumoButton>) {
  return <KumoButton {...props} variant={variant} className={`mesa-button mesa-button--${variant} ${className}`} />;
}
