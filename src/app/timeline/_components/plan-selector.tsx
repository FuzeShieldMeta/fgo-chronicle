"use client";

import {
  Fragment,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  normaliseServantClassName,
  sortFeaturedServants,
  type FeaturedServant,
} from "~/shared/featured-servants";
import {
  matchServantSearch,
  matchTextSearch,
  normaliseSearchText,
  parseSearchQuery,
  searchMatchTier,
  timelineSearchLimits,
  type ParsedSearchQuery,
} from "~/shared/timeline-search";
import { servantThumbnailSizes } from "../_lib/timeline-layout-config";
import { ServantThumbnail } from "./servant-thumbnail";

export const INLINE_TARGET_RADIO_MAX = 4;
export const LISTBOX_FILTER_THRESHOLD = 6;
export const CAMPAIGN_THUMBNAIL_STACK_MAX = 3;
export const MAX_CAMPAIGN_ROSTER_LABEL_SERVANTS = 6;
const MIN_INFERRED_GROUP_PREFIX_LENGTH = 3;
const MIN_GROUP_MEMBER_COUNT = 2;

export type PlanTargetOption = {
  value: string;
  name: string;
  searchServant?: {
    id: number;
    name: string;
    className?: string | null;
    rarity?: number | null;
  };
  thumbnailUrl?: string | null;
  rarity?: number | null;
  classLabel?: string;
  rateLabel?: string;
  isShared?: boolean;
  note?: string;
  disabled?: boolean;
};

export type PlanCampaignOption = {
  value: string;
  label: string;
  fullLabel: string;
  groupLabel?: string | null;
  sublabel?: string | null;
  triggerSublabel?: string | null;
  thumbnails?: readonly {
    id: number;
    name: string;
    thumbnailUrl?: string | null;
  }[];
  searchServants?: readonly FeaturedServant[];
  disabled?: boolean;
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function stripCampaignGroupPrefix(
  label: string,
  groupLabel?: string | null,
): string {
  const trimmedGroup = groupLabel?.trim();
  if (!trimmedGroup) return label;
  const pattern = new RegExp(
    `^${escapeRegExp(trimmedGroup)}\\s*[:\\-–]\\s*`,
    "i",
  );
  const stripped = label.replace(pattern, "").trim();
  return stripped || label;
}

function inferColonPrefix(name: string): string | null {
  const index = name.lastIndexOf(": ");
  if (index <= 0) return null;
  const prefix = name.slice(0, index).trim();
  return prefix.length >= MIN_INFERRED_GROUP_PREFIX_LENGTH ? prefix : null;
}

function suffixMentionsAnyServant(
  suffix: string,
  servants: readonly FeaturedServant[],
  formatServantName: (name: string) => string,
): boolean {
  const normalisedSuffix = normaliseSearchText(suffix);
  if (!normalisedSuffix) return false;
  return servants.some((servant) => {
    const canonical = normaliseSearchText(servant.name);
    const display = normaliseSearchText(formatServantName(servant.name));
    return (
      (Boolean(canonical) && normalisedSuffix.includes(canonical)) ||
      (Boolean(display) && normalisedSuffix.includes(display))
    );
  });
}

export function stripTrailingRosterSuffix(
  bannerName: string,
  servants: readonly FeaturedServant[],
  formatServantName: (name: string) => string = (name) => name,
): string | null {
  const colonIndex = bannerName.lastIndexOf(": ");
  if (colonIndex > 0) {
    const prefix = bannerName.slice(0, colonIndex).trim();
    const suffix = bannerName.slice(colonIndex + 2).trim();
    if (
      prefix &&
      suffixMentionsAnyServant(suffix, servants, formatServantName)
    ) {
      return prefix;
    }
  }
  return null;
}

export function formatServantRosterLabel(
  servants: readonly FeaturedServant[],
  formatServantName: (name: string) => string = (name) => name,
): string {
  return sortFeaturedServants(servants)
    .map((servant) => formatServantName(servant.name))
    .join(" / ");
}

export function buildCampaignDisplayLabels({
  bannerName,
  campaignGroupLabel,
  featuredServants,
  formatServantName = (name) => name,
}: {
  bannerName: string;
  campaignGroupLabel?: string | null;
  featuredServants?: readonly FeaturedServant[];
  formatServantName?: (name: string) => string;
}): {
  primaryLabel: string;
  subtitle: string | null;
} {
  if (!featuredServants?.length) {
    return { primaryLabel: bannerName, subtitle: null };
  }
  if (featuredServants.length > MAX_CAMPAIGN_ROSTER_LABEL_SERVANTS) {
    return {
      primaryLabel: bannerName,
      subtitle: `${featuredServants.length} featured Servants`,
    };
  }
  const primaryLabel = formatServantRosterLabel(
    featuredServants,
    formatServantName,
  );
  const extractedPrefix = stripTrailingRosterSuffix(
    bannerName,
    featuredServants,
    formatServantName,
  );
  const trimmedGroup = campaignGroupLabel?.trim() ?? "";
  const candidateSubtitle =
    extractedPrefix ??
    (trimmedGroup ||
      (normaliseSearchText(bannerName) !== normaliseSearchText(primaryLabel)
        ? bannerName
        : null));
  const subtitle =
    candidateSubtitle &&
    normaliseSearchText(candidateSubtitle) !== normaliseSearchText(primaryLabel)
      ? candidateSubtitle
      : null;
  return { primaryLabel, subtitle };
}

export function groupCampaignBanners<
  T extends {
    id: string;
    name: string;
    campaignGroupLabel?: string | null;
    featuredServants?: readonly FeaturedServant[];
  },
>(
  banners: readonly T[],
  formatServantName: (name: string) => string = (name) => name,
): Array<{
  banner: T;
  groupLabel: string | null;
  shortLabel: string;
  subtitle: string | null;
  optionSubtitle: string | null;
}> {
  const resolved = banners.map((banner) => {
    const { primaryLabel, subtitle } = buildCampaignDisplayLabels({
      bannerName: banner.name,
      campaignGroupLabel: banner.campaignGroupLabel,
      featuredServants: banner.featuredServants,
      formatServantName,
    });
    const trimmedGroup = banner.campaignGroupLabel?.trim() ?? "";
    const groupCandidate =
      trimmedGroup.length > 0
        ? trimmedGroup
        : (subtitle ?? inferColonPrefix(banner.name));
    return { banner, primaryLabel, subtitle, groupCandidate };
  });

  const counts = new Map<string, number>();
  const canonicalGroupLabels = new Map<string, string>();
  for (const item of resolved) {
    if (!item.groupCandidate) continue;
    const groupKey = normaliseSearchText(item.groupCandidate);
    if (!groupKey) continue;
    counts.set(groupKey, (counts.get(groupKey) ?? 0) + 1);
    if (!canonicalGroupLabels.has(groupKey)) {
      canonicalGroupLabels.set(groupKey, item.groupCandidate);
    }
  }
  const groupOrder: Array<string | null> = [];
  const buckets = new Map<
    string | null,
    Array<{
      banner: T;
      groupLabel: string | null;
      shortLabel: string;
      subtitle: string | null;
      optionSubtitle: string | null;
    }>
  >();

  for (const item of resolved) {
    const groupKey = item.groupCandidate
      ? normaliseSearchText(item.groupCandidate)
      : "";
    const activeGroup =
      groupKey && (counts.get(groupKey) ?? 0) >= MIN_GROUP_MEMBER_COUNT
        ? (canonicalGroupLabels.get(groupKey) ?? item.groupCandidate)
        : null;
    const bucketKey = activeGroup ? groupKey : null;
    if (!buckets.has(bucketKey)) {
      groupOrder.push(bucketKey);
      buckets.set(bucketKey, []);
    }
    const shortLabel =
      item.banner.featuredServants?.length &&
      item.banner.featuredServants.length <= MAX_CAMPAIGN_ROSTER_LABEL_SERVANTS
        ? item.primaryLabel
        : activeGroup
          ? stripCampaignGroupPrefix(item.primaryLabel, activeGroup)
          : item.primaryLabel;
    const triggerSubtitle = item.subtitle ?? activeGroup;
    const normalisedTriggerSubtitle = triggerSubtitle
      ? normaliseSearchText(triggerSubtitle)
      : "";
    const normalisedActiveGroup = activeGroup
      ? normaliseSearchText(activeGroup)
      : "";
    const isRedundantUnderGroup =
      Boolean(normalisedActiveGroup) &&
      Boolean(normalisedTriggerSubtitle) &&
      (normalisedActiveGroup === normalisedTriggerSubtitle ||
        normalisedActiveGroup.includes(normalisedTriggerSubtitle));
    const optionSubtitle =
      triggerSubtitle && !isRedundantUnderGroup ? triggerSubtitle : null;
    buckets.get(bucketKey)!.push({
      banner: item.banner,
      groupLabel: activeGroup,
      shortLabel,
      subtitle: triggerSubtitle,
      optionSubtitle,
    });
  }

  return groupOrder.flatMap((group) => buckets.get(group) ?? []);
}

function ThumbnailStack({
  thumbnails,
}: {
  thumbnails?: readonly {
    id: number;
    name: string;
    thumbnailUrl?: string | null;
  }[];
}) {
  if (!thumbnails?.length) return null;
  const visible = thumbnails.slice(0, CAMPAIGN_THUMBNAIL_STACK_MAX);
  return (
    <span className="summon-selector-avatars" aria-hidden="true">
      {visible.map((item) => (
        <ServantThumbnail
          key={item.id}
          url={item.thumbnailUrl}
          name={item.name}
          size={servantThumbnailSizes.stack}
        />
      ))}
    </span>
  );
}

function TargetMetaLine({ option }: { option: PlanTargetOption }) {
  const hasMetadata =
    option.rarity != null ||
    Boolean(option.classLabel) ||
    Boolean(option.rateLabel) ||
    Boolean(option.isShared) ||
    Boolean(option.note);
  if (!hasMetadata) return null;
  return (
    <span className="summon-target-meta">
      {option.rarity != null ? (
        <span className="timeline-rarity-tag" data-rarity={option.rarity}>
          ★{option.rarity}
        </span>
      ) : null}
      {option.classLabel ? (
        <span className="summon-target-class">{option.classLabel}</span>
      ) : null}
      {option.rateLabel ? (
        <span className="summon-target-rate">{option.rateLabel}</span>
      ) : null}
      {option.isShared ? (
        <span className="summon-target-tag" data-tag="shared">
          Shared
        </span>
      ) : null}
      {option.note ? (
        <span className="summon-target-note">{option.note}</span>
      ) : null}
    </span>
  );
}

export function PlanTargetRadioGroup({
  labelId,
  options,
  selectedValue,
  onSelect,
}: {
  labelId: string;
  options: readonly PlanTargetOption[];
  selectedValue: string;
  onSelect: (value: string) => void;
}) {
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const enabledIndices = useMemo(
    () => options.flatMap((option, index) => (option.disabled ? [] : [index])),
    [options],
  );
  const selectedIndex = options.findIndex(
    (option) => option.value === selectedValue && !option.disabled,
  );
  const tabStopIndex =
    selectedIndex >= 0 ? selectedIndex : (enabledIndices[0] ?? 0);

  function handleKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ) {
    if (enabledIndices.length === 0) return;
    const pos = enabledIndices.indexOf(currentIndex);
    let nextEnabledPos: number | null = null;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      nextEnabledPos = pos < 0 ? 0 : (pos + 1) % enabledIndices.length;
    } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      nextEnabledPos =
        pos < 0
          ? enabledIndices.length - 1
          : (pos - 1 + enabledIndices.length) % enabledIndices.length;
    } else if (event.key === "Home") {
      nextEnabledPos = 0;
    } else if (event.key === "End") {
      nextEnabledPos = enabledIndices.length - 1;
    }
    if (nextEnabledPos === null) return;
    const nextIndex = enabledIndices[nextEnabledPos];
    if (nextIndex === undefined) return;
    event.preventDefault();
    const nextOption = options[nextIndex];
    if (!nextOption) return;
    onSelect(nextOption.value);
    buttonRefs.current[nextIndex]?.focus();
  }

  return (
    <div
      className="summon-target-radiogroup"
      role="radiogroup"
      aria-labelledby={labelId}
    >
      {options.map((option, index) => {
        const isSelected = option.value === selectedValue;
        return (
          <button
            key={option.value}
            ref={(node) => {
              buttonRefs.current[index] = node;
            }}
            type="button"
            role="radio"
            aria-checked={isSelected}
            disabled={option.disabled}
            tabIndex={index === tabStopIndex ? 0 : -1}
            className="summon-target-row"
            data-selected={isSelected ? "true" : undefined}
            onClick={() => {
              if (!option.disabled) onSelect(option.value);
            }}
            onKeyDown={(event) => handleKeyDown(event, index)}
          >
            <ServantThumbnail
              url={option.thumbnailUrl}
              name={option.name}
              size={servantThumbnailSizes.row}
            />
            <span className="summon-target-row-copy">
              <span className="summon-target-row-name">{option.name}</span>
              <TargetMetaLine option={option} />
            </span>
            {isSelected ? (
              <span className="summon-selector-check" aria-hidden="true">
                ✓
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

type ListboxBaseItem = {
  value: string;
  groupLabel?: string | null;
  disabled?: boolean;
};

function PlanCustomListbox<T extends ListboxBaseItem>({
  labelId,
  options,
  selectedValue,
  onSelect,
  filterPlaceholder,
  emptyFilterMessage,
  matchesFilter,
  renderTriggerContent,
  renderOptionContent,
}: {
  labelId: string;
  options: readonly T[];
  selectedValue: string;
  onSelect: (value: string) => void;
  filterPlaceholder: string;
  emptyFilterMessage: string;
  matchesFilter: (option: T, parsed: ParsedSearchQuery) => boolean;
  renderTriggerContent: (selected: T | undefined) => ReactNode;
  renderOptionContent: (option: T, isSelected: boolean) => ReactNode;
}) {
  const baseId = useId();
  const triggerId = `${baseId}-trigger`;
  const listboxId = `${baseId}-listbox`;
  const [open, setOpen] = useState(false);
  const [filterText, setFilterText] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);

  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const filterInputRef = useRef<HTMLInputElement>(null);

  const selectableCount = useMemo(
    () => options.filter((option) => !option.disabled).length,
    [options],
  );
  const showFilter = selectableCount >= LISTBOX_FILTER_THRESHOLD;

  const parsedFilter = useMemo(
    () =>
      showFilter
        ? parseSearchQuery(filterText, {
            minLength: timelineSearchLimits.inPageMinimumQueryCharacters,
          })
        : null,
    [filterText, showFilter],
  );

  const visibleOptions = useMemo(() => {
    if (!parsedFilter) return options;
    return options.filter((option) => matchesFilter(option, parsedFilter));
  }, [matchesFilter, options, parsedFilter]);

  const enabledIndices = useMemo(
    () =>
      visibleOptions.flatMap((option, index) =>
        option.disabled ? [] : [index],
      ),
    [visibleOptions],
  );

  const selectedOption = useMemo(
    () => options.find((option) => option.value === selectedValue),
    [options, selectedValue],
  );

  function closePopover(restoreFocus: boolean) {
    setOpen(false);
    setFilterText("");
    if (restoreFocus) {
      requestAnimationFrame(() => triggerRef.current?.focus());
    }
  }

  function commitSelection(option: T) {
    if (option.disabled) return;
    onSelect(option.value);
    closePopover(true);
  }

  const wasOpenRef = useRef(false);
  const lastFilterRef = useRef("");

  // Initialise active index on open or filter change, and clamp only if options shrink
  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      lastFilterRef.current = "";
      return;
    }
    const justOpened = !wasOpenRef.current;
    const filterChanged = lastFilterRef.current !== filterText;
    wasOpenRef.current = true;
    lastFilterRef.current = filterText;

    if (justOpened || filterChanged) {
      const currentSelectedIdx = visibleOptions.findIndex(
        (option) => option.value === selectedValue && !option.disabled,
      );
      setActiveIndex(
        currentSelectedIdx >= 0
          ? currentSelectedIdx
          : (enabledIndices[0] ?? -1),
      );
      return;
    }
    setActiveIndex((current) =>
      enabledIndices.includes(current) ? current : (enabledIndices[0] ?? -1),
    );
  }, [enabledIndices, filterText, open, selectedValue, visibleOptions]);

  // Focus filter input or listbox and scroll popover into view when opened
  useEffect(() => {
    if (!open) return;
    if (showFilter) {
      filterInputRef.current?.focus({ preventScroll: true });
    } else {
      listRef.current?.focus({ preventScroll: true });
    }
    popoverRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [open, showFilter]);

  // Keep active option visible inside the scrollable popover
  useEffect(() => {
    if (!open || activeIndex < 0) return;
    const optionEl = document.getElementById(`${listboxId}-opt-${activeIndex}`);
    optionEl?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex, listboxId, open]);

  // Outside pointer dismissal and capture-phase Escape handling
  useEffect(() => {
    if (!open) return;
    function handleOutsidePointer(event: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        closePopover(false);
      }
    }
    function handleEscape(event: globalThis.KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      if (
        showFilter &&
        document.activeElement === filterInputRef.current &&
        filterText.length > 0
      ) {
        setFilterText("");
        return;
      }
      closePopover(true);
    }
    document.addEventListener("mousedown", handleOutsidePointer);
    document.addEventListener("keydown", handleEscape, true);
    return () => {
      document.removeEventListener("mousedown", handleOutsidePointer);
      document.removeEventListener("keydown", handleEscape, true);
    };
  }, [filterText.length, open, showFilter]);

  function moveActive(direction: "next" | "prev" | "first" | "last") {
    if (enabledIndices.length === 0) return;
    const currentPos = enabledIndices.indexOf(activeIndex);
    let nextPos = 0;
    if (direction === "next") {
      nextPos = currentPos < 0 ? 0 : (currentPos + 1) % enabledIndices.length;
    } else if (direction === "prev") {
      nextPos =
        currentPos < 0
          ? enabledIndices.length - 1
          : (currentPos - 1 + enabledIndices.length) % enabledIndices.length;
    } else if (direction === "last") {
      nextPos = enabledIndices.length - 1;
    }
    setActiveIndex(enabledIndices[nextPos] ?? -1);
  }

  function handleNavigationKeyDown(
    event: KeyboardEvent<HTMLElement>,
    isInputFocused: boolean,
  ) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      moveActive("next");
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      moveActive("prev");
    } else if (event.key === "Home" && !isInputFocused) {
      event.preventDefault();
      moveActive("first");
    } else if (event.key === "End" && !isInputFocused) {
      event.preventDefault();
      moveActive("last");
    } else if (
      event.key === "Enter" ||
      (event.key === " " && !isInputFocused)
    ) {
      event.preventDefault();
      const chosen = visibleOptions[activeIndex];
      if (chosen && !chosen.disabled) {
        commitSelection(chosen);
      }
    } else if (event.key === "Tab") {
      closePopover(false);
    }
  }

  function handleTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
    }
  }

  const activeDescendantId =
    open && activeIndex >= 0 && activeIndex < visibleOptions.length
      ? `${listboxId}-opt-${activeIndex}`
      : undefined;

  // Group contiguous options that share a non-null groupLabel
  const groupedSections = useMemo(() => {
    const sections: Array<{
      groupLabel: string | null;
      items: Array<{ option: T; flatIndex: number }>;
    }> = [];
    visibleOptions.forEach((option, flatIndex) => {
      const label = option.groupLabel ?? null;
      const last = sections[sections.length - 1];
      if (last?.groupLabel === label) {
        last.items.push({ option, flatIndex });
      } else {
        sections.push({
          groupLabel: label,
          items: [{ option, flatIndex }],
        });
      }
    });
    return sections;
  }, [visibleOptions]);

  return (
    <div className="summon-listbox-wrap" ref={wrapRef}>
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        className="summon-listbox-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-labelledby={`${labelId} ${triggerId}`}
        data-value={selectedValue}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className="summon-listbox-trigger-body">
          {renderTriggerContent(selectedOption)}
        </span>
        <span className="summon-listbox-chevron" aria-hidden="true">
          {open ? "▴" : "▾"}
        </span>
      </button>

      {open ? (
        <div
          ref={popoverRef}
          className="summon-listbox-popover"
          data-open="true"
        >
          {showFilter ? (
            <div className="summon-listbox-filter-wrap">
              <input
                ref={filterInputRef}
                type="search"
                className="summon-listbox-filter-input"
                value={filterText}
                placeholder={filterPlaceholder}
                aria-label={filterPlaceholder}
                aria-controls={listboxId}
                aria-activedescendant={activeDescendantId}
                maxLength={timelineSearchLimits.maximumQueryCharacters}
                autoComplete="off"
                onChange={(event) => setFilterText(event.target.value)}
                onKeyDown={(event) => handleNavigationKeyDown(event, true)}
              />
              {filterText.length > 0 ? (
                <button
                  type="button"
                  className="summon-listbox-filter-clear"
                  aria-label="Clear filter"
                  onClick={() => {
                    setFilterText("");
                    filterInputRef.current?.focus();
                  }}
                >
                  Clear
                </button>
              ) : null}
            </div>
          ) : null}

          <div
            ref={listRef}
            id={listboxId}
            role="listbox"
            aria-labelledby={labelId}
            aria-activedescendant={showFilter ? undefined : activeDescendantId}
            tabIndex={showFilter ? -1 : 0}
            className="summon-listbox-options"
            onKeyDown={(event) => handleNavigationKeyDown(event, false)}
          >
            {visibleOptions.length === 0 ? (
              <div className="summon-listbox-empty" role="status">
                <p>{emptyFilterMessage}</p>
                {filterText.length > 0 ? (
                  <button
                    type="button"
                    className="summon-secondary-btn"
                    onClick={() => {
                      setFilterText("");
                      filterInputRef.current?.focus();
                    }}
                  >
                    Clear filter
                  </button>
                ) : null}
              </div>
            ) : (
              groupedSections.map((section, sectionIndex) => {
                const groupHeadingId = `${listboxId}-group-${sectionIndex}`;
                const optionElements = section.items.map(
                  ({ option, flatIndex }) => {
                    const isSelected = option.value === selectedValue;
                    const isActive = flatIndex === activeIndex;
                    return (
                      <div
                        key={option.value}
                        id={`${listboxId}-opt-${flatIndex}`}
                        role="option"
                        aria-selected={isSelected}
                        aria-disabled={option.disabled ? true : undefined}
                        className="summon-listbox-option"
                        data-selected={isSelected ? "true" : undefined}
                        data-active={isActive ? "true" : undefined}
                        data-disabled={option.disabled ? "true" : undefined}
                        onMouseEnter={() => {
                          if (!option.disabled) setActiveIndex(flatIndex);
                        }}
                        onMouseDown={(event) => {
                          // Prevent blur before click commits selection
                          event.preventDefault();
                        }}
                        onClick={() => commitSelection(option)}
                      >
                        {renderOptionContent(option, isSelected)}
                      </div>
                    );
                  },
                );

                if (section.groupLabel) {
                  return (
                    <div
                      key={`${section.groupLabel}-${sectionIndex}`}
                      role="group"
                      aria-labelledby={groupHeadingId}
                      className="summon-listbox-group"
                    >
                      <div
                        id={groupHeadingId}
                        className="summon-listbox-group-label"
                      >
                        {section.groupLabel}
                      </div>
                      {optionElements}
                    </div>
                  );
                }

                return (
                  <Fragment key={`flat-${sectionIndex}`}>
                    {optionElements}
                  </Fragment>
                );
              })
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function matchesTargetOption(
  option: PlanTargetOption,
  parsed: ParsedSearchQuery,
): boolean {
  if (option.searchServant) {
    if (
      matchServantSearch(
        {
          ...option.searchServant,
          className: normaliseServantClassName(option.searchServant.className),
        },
        parsed,
      ) !== searchMatchTier.none
    ) {
      return true;
    }
  }
  return matchTextSearch(option.name, parsed) !== searchMatchTier.none;
}

function matchesCampaignOption(
  option: PlanCampaignOption,
  parsed: ParsedSearchQuery,
): boolean {
  if (
    matchTextSearch(option.fullLabel, parsed) !== searchMatchTier.none ||
    matchTextSearch(option.label, parsed) !== searchMatchTier.none
  ) {
    return true;
  }
  if (
    option.groupLabel &&
    matchTextSearch(option.groupLabel, parsed) !== searchMatchTier.none
  ) {
    return true;
  }
  if (
    option.sublabel &&
    matchTextSearch(option.sublabel, parsed) !== searchMatchTier.none
  ) {
    return true;
  }
  if (
    option.triggerSublabel &&
    matchTextSearch(option.triggerSublabel, parsed) !== searchMatchTier.none
  ) {
    return true;
  }
  return Boolean(
    option.searchServants?.some(
      (servant) =>
        matchServantSearch(
          {
            ...servant,
            className: normaliseServantClassName(servant.className),
          },
          parsed,
        ) !== searchMatchTier.none,
    ),
  );
}

export function PlanTargetListbox({
  labelId,
  options,
  selectedValue,
  onSelect,
}: {
  labelId: string;
  options: readonly PlanTargetOption[];
  selectedValue: string;
  onSelect: (value: string) => void;
}) {
  return (
    <PlanCustomListbox
      labelId={labelId}
      options={options}
      selectedValue={selectedValue}
      onSelect={onSelect}
      filterPlaceholder="Filter featured Servants…"
      emptyFilterMessage="No featured Servants match this filter."
      matchesFilter={matchesTargetOption}
      renderTriggerContent={(selected) =>
        selected ? (
          <span className="summon-listbox-trigger-servant">
            <ServantThumbnail
              url={selected.thumbnailUrl}
              name={selected.name}
              size={servantThumbnailSizes.compact}
            />
            <span className="summon-listbox-trigger-copy">
              <span className="summon-listbox-trigger-title">
                {selected.name}
              </span>
              <TargetMetaLine option={selected} />
            </span>
          </span>
        ) : (
          <span className="summon-listbox-placeholder">Choose a target</span>
        )
      }
      renderOptionContent={(option, isSelected) => (
        <>
          <ServantThumbnail
            url={option.thumbnailUrl}
            name={option.name}
            size={servantThumbnailSizes.row}
          />
          <span className="summon-target-row-copy">
            <span className="summon-target-row-name">{option.name}</span>
            <TargetMetaLine option={option} />
          </span>
          {isSelected ? (
            <span className="summon-selector-check" aria-hidden="true">
              ✓
            </span>
          ) : null}
        </>
      )}
    />
  );
}

export function PlanCampaignListbox({
  labelId,
  options,
  selectedValue,
  placeholder,
  filterPlaceholder,
  emptyFilterMessage,
  onSelect,
}: {
  labelId: string;
  options: readonly PlanCampaignOption[];
  selectedValue: string;
  placeholder: string;
  filterPlaceholder: string;
  emptyFilterMessage: string;
  onSelect: (value: string) => void;
}) {
  return (
    <PlanCustomListbox
      labelId={labelId}
      options={options}
      selectedValue={selectedValue}
      onSelect={onSelect}
      filterPlaceholder={filterPlaceholder}
      emptyFilterMessage={emptyFilterMessage}
      matchesFilter={matchesCampaignOption}
      renderTriggerContent={(selected) =>
        selected ? (
          <span className="summon-listbox-trigger-campaign">
            <ThumbnailStack thumbnails={selected.thumbnails} />
            <span className="summon-listbox-trigger-copy">
              <span className="summon-listbox-trigger-title">
                {selected.label}
              </span>
              {selected.triggerSublabel !== undefined ? (
                selected.triggerSublabel ? (
                  <span className="summon-listbox-trigger-sub">
                    {selected.triggerSublabel}
                  </span>
                ) : null
              ) : selected.groupLabel || selected.sublabel ? (
                <span className="summon-listbox-trigger-sub">
                  {[selected.groupLabel, selected.sublabel]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              ) : null}
            </span>
          </span>
        ) : (
          <span className="summon-listbox-placeholder">{placeholder}</span>
        )
      }
      renderOptionContent={(option, isSelected) => (
        <>
          <ThumbnailStack thumbnails={option.thumbnails} />
          <span className="summon-listbox-option-copy">
            <span className="summon-listbox-option-title">{option.label}</span>
            {option.sublabel ? (
              <span className="summon-listbox-option-sub">
                {option.sublabel}
              </span>
            ) : null}
          </span>
          {isSelected ? (
            <span className="summon-selector-check" aria-hidden="true">
              ✓
            </span>
          ) : null}
        </>
      )}
    />
  );
}
