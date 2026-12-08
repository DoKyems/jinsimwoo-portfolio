"use client";

import type { ComponentProps } from "react";
import { Toaster } from "@/components/ui/sonner";
import MenuEditor from "./menu-editor";

export type MenuAdminProps = ComponentProps<typeof MenuEditor> & { open: boolean };

export default function MenuAdmin({ open, ...props }: MenuAdminProps) {
  return (
    <>
      {open && <MenuEditor {...props} />}
      <Toaster position="top-center" richColors closeButton />
    </>
  );
}
