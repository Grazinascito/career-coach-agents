import {
  RiBriefcaseLine,
  RiChat3Line,
  RiEqualizerLine,
  RiFileCheckLine,
  RiMenuLine,
  RiShieldCheckLine,
} from "@remixicon/react";
import { Counter } from "@/components/base/badges/counter";
import { Button } from "@/components/base/buttons/button";
import { IconButton } from "@/components/base/buttons/icon-button";
import { Divider } from "@/components/base/divider/divider";
import { Drawer, DrawerBody, DrawerHeader } from "@/components/base/drawer/drawer";
import { cx } from "@/utils/cx";
import { VISIBLE_AGENTS } from "../data/mockData";
import type { AgentId, WorkspaceView } from "../types/career";
import { AgentAvatar } from "./AgentAvatar";

interface SidebarProps {
  activeView: WorkspaceView;
  activeAgent: AgentId;
  activeRulesCount: number;
  mobileOpen: boolean;
  onToggleMobile: (open: boolean) => void;
  onSelectView: (view: WorkspaceView) => void;
  onSelectSpecialist: (agentId: AgentId) => void;
  onOpenPreferences: () => void;
}

export function Sidebar({
  activeView,
  activeAgent,
  activeRulesCount,
  mobileOpen,
  onToggleMobile,
  onSelectView,
  onSelectSpecialist,
  onOpenPreferences,
}: SidebarProps) {
  const navItems: Array<{
    id: WorkspaceView;
    label: string;
    icon: typeof RiBriefcaseLine;
  }> = [
    { id: "jobs", label: "Jobs", icon: RiBriefcaseLine },
    { id: "ats", label: "ATS Checker", icon: RiFileCheckLine },
    { id: "coach", label: "Coach", icon: RiChat3Line },
  ];

  const handleNav = (view: WorkspaceView) => {
    onSelectView(view);
    onToggleMobile(false);
  };

  const handleSpecialist = (agentId: AgentId) => {
    onSelectSpecialist(agentId);
    onToggleMobile(false);
  };

  const navAndSpecialists = (
    <div className="flex flex-1 flex-col gap-5 overflow-y-auto p-3">
      <nav aria-label="Main navigation" className="flex flex-col gap-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNav(item.id)}
              aria-current={isActive ? "page" : undefined}
              className={cx(
                "relative flex w-full cursor-pointer items-center gap-2.5 rounded-2lg px-3 py-2 text-left text-[14px] leading-[20px] transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring",
                isActive
                  ? "bg-background-secondary-default font-semibold text-[#0A0A0A]"
                  : "font-medium text-[#3F3F46] hover:bg-background-secondary-default hover:text-[#0A0A0A]",
              )}
            >
              {isActive && (
                <span
                  className="absolute top-1.5 bottom-1.5 left-0 w-1 rounded-r-full bg-[#00DDB3]"
                  aria-hidden="true"
                />
              )}
              <Icon
                className={cx(
                  "size-[18px] shrink-0",
                  isActive ? "text-[#0A0A0A]" : "text-[#3F3F46]",
                )}
                aria-hidden="true"
              />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <Divider />

      <div className="flex flex-col gap-2">
        <div className="px-3 text-[13px] leading-[18px] font-semibold text-[#3F3F46]">
          Specialists
        </div>
        <ul className="flex flex-col gap-1">
          {VISIBLE_AGENTS.map((agent) => {
            const isFocused = activeView === "coach" && activeAgent === agent.id;
            return (
              <li key={agent.id}>
                <button
                  type="button"
                  onClick={() => handleSpecialist(agent.id)}
                  className={cx(
                    "flex w-full cursor-pointer items-center gap-2.5 rounded-2lg px-2.5 py-2 text-left text-[13px] leading-[18px] transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring",
                    isFocused
                      ? "bg-background-secondary-default font-semibold text-[#0A0A0A]"
                      : "font-medium text-[#3F3F46] hover:bg-background-secondary-default hover:text-[#0A0A0A]",
                  )}
                >
                  <AgentAvatar agentId={agent.id} size="xs" />
                  <span className="truncate">{agent.name}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );

  const footerUtility = (
    <div className="flex flex-col gap-2 border-t border-separator-border bg-background-primary-default p-3">
      <Button
        variant="secondary"
        size="small"
        onClick={() => {
          onOpenPreferences();
          onToggleMobile(false);
        }}
        className="w-full justify-between px-2.5 h-9"
        aria-label={`Open Preferences and Memory (${activeRulesCount} saved ${activeRulesCount === 1 ? "rule" : "rules"})`}
      >
        <span className="inline-flex items-center gap-1.5 text-[13px] leading-[18px] font-medium text-[#0A0A0A] whitespace-nowrap">
          <RiEqualizerLine className="size-4 shrink-0 text-[#3F3F46]" aria-hidden="true" />
          <span>Preferences &amp; Memory</span>
        </span>
        <Counter color="neutral" className="tabular-nums text-[13px] font-medium">
          {activeRulesCount}
        </Counter>
      </Button>

      <Button
        variant="ghost"
        size="small"
        onClick={() => {
          onOpenPreferences();
          onToggleMobile(false);
        }}
        className="w-full justify-start px-2.5 text-[13px] leading-[18px] font-medium text-[#3F3F46] hover:text-[#0A0A0A]"
      >
        <span className="inline-flex items-center gap-1.5">
          <RiShieldCheckLine className="size-4 shrink-0 text-[#06BD1B]" aria-hidden="true" />
          <span>Privacy active</span>
        </span>
      </Button>
    </div>
  );

  return (
    <>
      {/* Mobile Header Bar (< lg) */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-separator-border bg-background-primary-default px-4 lg:hidden">
        <div className="flex items-center gap-2.5">
          <IconButton
            icon={RiMenuLine}
            size="small"
            aria-label="Open navigation menu"
            onClick={() => onToggleMobile(true)}
          />
          <span className="inline-flex size-6 items-center justify-center rounded-md bg-[#00DDB3]">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
              <path
                d="M5 16.5L10 11.5L13.5 15L19 7.5"
                stroke="#0A0A0A"
                strokeWidth="2.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <span className="text-headline-semibold text-text-primary">PathPulse</span>
        </div>

        <Button
          variant="secondary"
          size="small"
          onClick={onOpenPreferences}
          aria-label={`Open Preferences and Memory (${activeRulesCount})`}
          className="gap-1.5 px-2.5"
        >
          <span className="inline-flex items-center gap-1.5 tabular-nums">
            <RiEqualizerLine className="size-3.5 text-foreground-icon-secondary" aria-hidden="true" />
            <span>{activeRulesCount}</span>
          </span>
        </Button>
      </header>

      {/* Desktop Fixed Left Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[240px] flex-col border-r border-separator-border bg-background-primary-default lg:flex">
        <div className="flex h-16 items-center border-b border-separator-border px-5">
          <button
            type="button"
            onClick={() => handleNav("jobs")}
            className="flex cursor-pointer items-center gap-2.5 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
            aria-label="PathPulse Home"
          >
            <span
              className="flex size-7 shrink-0 items-center justify-center rounded-md bg-[#00DDB3]"
              aria-hidden="true"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                <path
                  d="M5 16.5L10 11.5L13.5 15L19 7.5"
                  stroke="#0A0A0A"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <span className="text-headline-semibold text-text-primary">PathPulse</span>
          </button>
        </div>
        {navAndSpecialists}
        {footerUtility}
      </aside>

      {/* Mobile Navigation BoardUI Drawer */}
      <Drawer
        placement="start"
        size="sm"
        isOpen={mobileOpen}
        onOpenChange={onToggleMobile}
        aria-label="Navigation menu"
      >
        <DrawerHeader title="PathPulse" />
        <DrawerBody className="flex flex-col p-0">
          {navAndSpecialists}
          {footerUtility}
        </DrawerBody>
      </Drawer>
    </>
  );
}
