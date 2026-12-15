import type { ReactNode } from 'react';
import type { InteractiveBlock } from '@/src/interactive/schemas/protocol';
import {
  ConfirmActionsView,
  CopyTextButtonView,
  InteractiveButtonGroupView,
  InteractiveButtonView,
  ModalTriggerView,
  SafeLinkView,
  type ActionDispatcher,
} from '@/src/interactive/components/ActionControls';
import {
  CheckboxBlockView,
  CheckboxGroupBlockView,
  DatePickerBlockView,
  InteractiveFormBlockView,
  RadioGroupBlockView,
  SelectBlockView,
  SliderBlockView,
  TextInputBlockView,
} from '@/src/interactive/components/FormControls';
import {
  CardBlockView,
  CollapsibleBlockView,
  DataChartView,
  InteractiveDataTable,
  ListBlockView,
  MediaPreviewView,
  ProjectAndFileAnalysisView,
  TabsBlockView,
  type NestedBlockRenderer,
} from '@/src/interactive/components/StructuredBlocks';

export function renderRegisteredBlock(params: {
  block: InteractiveBlock;
  index: number;
  onAction: ActionDispatcher;
  onOpenModal: (title: string, blocks: InteractiveBlock[]) => void;
  renderNested: NestedBlockRenderer;
}): ReactNode {
  const { block, index, onAction, onOpenModal, renderNested } = params;
  const key = block.id || `${block.type}-${index}`;

  switch (block.type) {
    case 'button':
      return <InteractiveButtonView key={key} block={block} onAction={onAction} />;
    case 'button_group':
      return <InteractiveButtonGroupView key={key} block={block} onAction={onAction} />;
    case 'confirm_actions':
      return <ConfirmActionsView key={key} block={block} onAction={onAction} />;
    case 'copy_button':
      return <CopyTextButtonView key={key} block={block} />;
    case 'link':
      return <SafeLinkView key={key} block={block} />;
    case 'modal_trigger':
      return <ModalTriggerView key={key} block={block} onOpenModal={onOpenModal} />;
    case 'text_input':
      return <TextInputBlockView key={key} block={block} onAction={onAction} />;
    case 'checkbox':
      return <CheckboxBlockView key={key} block={block} onAction={onAction} />;
    case 'checkbox_group':
      return <CheckboxGroupBlockView key={key} block={block} onAction={onAction} />;
    case 'radio_group':
      return <RadioGroupBlockView key={key} block={block} onAction={onAction} />;
    case 'select':
      return <SelectBlockView key={key} block={block} onAction={onAction} />;
    case 'slider':
      return <SliderBlockView key={key} block={block} onAction={onAction} />;
    case 'date_picker':
      return <DatePickerBlockView key={key} block={block} onAction={onAction} />;
    case 'form':
      return <InteractiveFormBlockView key={key} block={block} onAction={onAction} />;
    case 'card':
      return <CardBlockView key={key} card={block} onAction={onAction} />;
    case 'card_grid':
      return (
        <div key={key} className="space-y-2.5">
          {block.title && (
            <h4 className="text-sm font-semibold text-slate-900 dark:text-white" dir="auto">
              {block.title}
            </h4>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            {block.cards.map((c, ci) => (
              <CardBlockView key={ci} card={c} onAction={onAction} />
            ))}
          </div>
        </div>
      );
    case 'list':
      return <ListBlockView key={key} block={block} onAction={onAction} />;
    case 'table':
      return (
        <InteractiveDataTable
          key={key}
          title={block.title}
          columns={block.columns}
          rows={block.rows}
          searchable={block.searchable}
          sortable={block.sortable}
        />
      );
    case 'tabs':
      return (
        <TabsBlockView
          key={key}
          block={block}
          onAction={onAction}
          onOpenModal={onOpenModal}
          renderNested={renderNested}
        />
      );
    case 'collapsible':
      return (
        <CollapsibleBlockView
          key={key}
          block={block}
          onAction={onAction}
          onOpenModal={onOpenModal}
          renderNested={renderNested}
        />
      );
    case 'chart':
      return (
        <DataChartView
          key={key}
          title={block.title}
          chartType={block.chartType}
          xKey={block.xKey}
          yKey={block.yKey}
          series={block.series}
          data={block.data}
        />
      );
    case 'image':
    case 'image_gallery':
    case 'video':
      return <MediaPreviewView key={key} block={block} />;
    case 'project_preview':
    case 'file_analysis':
      return <ProjectAndFileAnalysisView key={key} block={block} />;
    default:
      return null;
  }
}
