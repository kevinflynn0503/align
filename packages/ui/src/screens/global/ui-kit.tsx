import { IconComponents } from "@tabler/icons-react";

import { isComponentLibrary } from "../../components/sidebar.js";
import { Button, Empty, Row, Surface, Text } from "../../components/primitives.js";
import { msg } from "../../lib/i18n.js";
import { useStore } from "../../store.js";

export interface UiKitShowcaseScreenProps {
  readonly className?: string;
}

/**
 * The project's component library: the components registered in its context, nothing bundled.
 * Components are produced by the coordinator from the project's own code (the `align-ui-kit`
 * skill), so an empty library is only reachable by a direct route and offers to start one.
 */
export function UiKitShowcaseScreen({ className }: UiKitShowcaseScreenProps = {}) {
  const s = useStore();
  const components = s.contextResources.filter(isComponentLibrary);
  return (
    <div className={className ?? "h-full overflow-y-auto px-6 py-6"}>
      <div className="mx-auto flex w-full max-w-[720px] flex-col gap-4">
        <header className="min-w-0">
          <h1 className="min-w-0 truncate text-[15px] font-semibold text-text-1">
            {msg("UI 组件库")}
          </h1>
          <Text tone={3} className="mt-1 text-[12.5px]">
            {msg("从项目代码里整理出的组件，点开查看预览与源码。")}
          </Text>
        </header>
        {components.length === 0 ? (
          <Empty
            icon={<IconComponents />}
            action={
              <Button variant="secondary" size="sm" onClick={() => s.go("chat")}>
                {msg("让总负责整理组件库")}
              </Button>
            }
          >
            {msg("还没有登记的组件。让总负责从项目代码里整理一份。")}
          </Empty>
        ) : (
          <Surface className="p-1.5">
            {components.map((resource) => (
              <Row
                key={resource.id}
                icon={<IconComponents />}
                trailing={<span className="max-w-[260px] truncate">{resource.path}</span>}
                onClick={() => s.openFile(resource.path)}
              >
                {resource.title}
              </Row>
            ))}
          </Surface>
        )}
      </div>
    </div>
  );
}
