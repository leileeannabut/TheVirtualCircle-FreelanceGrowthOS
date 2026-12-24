"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { input } from "@/components/ui/form";

export function InvoiceLines() {
  const [n, set] = useState(1);
  return (
    <div className="space-y-2">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="grid grid-cols-[1fr_4.5rem_6.5rem] gap-2">
          <input name="line_what" aria-label={`Line ${i + 1}: what for`} placeholder="What for" maxLength={300} className={input} />
          <input name="line_qty" aria-label={`Line ${i + 1}: quantity`} defaultValue="1" inputMode="decimal" className={input} />
          <input name="line_price" aria-label={`Line ${i + 1}: price each`} placeholder="Price" inputMode="decimal" className={input} />
        </div>
      ))}
      {n < 30 && <Button type="button" size="sm" variant="ghost" onClick={() => set(n + 1)}>Add a line</Button>}
    </div>
  );
}
