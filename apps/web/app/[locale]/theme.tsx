'use client';
import { Moon, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function Theme({ label }: { label: string }) {
  function toggle() {
    const current = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    const next = current === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch { /* Storage may be disabled. */ }
  }
  return <Button type="button" variant="outline" size="icon" onClick={toggle} aria-label={label} title={label}><Moon className="theme-moon" aria-hidden="true" size={18} /><Sun className="theme-sun" aria-hidden="true" size={18} /></Button>;
}
