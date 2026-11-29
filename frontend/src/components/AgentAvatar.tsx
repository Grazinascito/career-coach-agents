import {
  RiBookOpenLine,
  RiCompass3Line,
  RiMicLine,
  RiQuillPenLine,
} from "@remixicon/react";
import type { AgentId } from "../types/career";
import { cx } from "@/utils/cx";

interface AgentAvatarProps {
  agentId: AgentId;
  size?: "xs" | "sm" | "md";
  className?: string;
}

const AGENT_STYLE: Record<
  AgentId,
  {
    bg: string;
    iconColor: string;
    label: string;
    Icon: typeof RiCompass3Line;
  }
> = {
  "job-hunter": {
    bg: "bg-[#00DDB3]",
    iconColor: "text-[#0A0A0A]",
    label: "Job Hunter",
    Icon: RiCompass3Line,
  },
  "gaps-guide": {
    bg: "bg-[#3A86FF]",
    iconColor: "text-[#FFFFFF]",
    label: "Study Guide",
    Icon: RiBookOpenLine,
  },
  "interview-coach": {
    bg: "bg-[#FF8000]",
    iconColor: "text-[#FFFFFF]",
    label: "Interview Coach",
    Icon: RiMicLine,
  },
  "cover-letter": {
    bg: "bg-[#FFBF00]",
    iconColor: "text-[#0A0A0A]",
    label: "Cover Letter Writer",
    Icon: RiQuillPenLine,
  },
};

const SIZE_CLASSES: Record<"xs" | "sm" | "md", { box: string; icon: string }> = {
  xs: { box: "size-6", icon: "size-3.5" },
  sm: { box: "size-7", icon: "size-4" },
  md: { box: "size-9", icon: "size-[18px]" },
};

export function AgentAvatar({ agentId, size = "sm", className }: AgentAvatarProps) {
  const config = AGENT_STYLE[agentId];
  const Icon = config.Icon;
  const dims = SIZE_CLASSES[size];

  return (
    <span
      className={cx(
        dims.box,
        config.bg,
        "inline-flex shrink-0 items-center justify-center rounded-full",
        className,
      )}
      aria-hidden="true"
      title={config.label}
    >
      <Icon className={cx(dims.icon, config.iconColor)} aria-hidden="true" />
    </span>
  );
}
