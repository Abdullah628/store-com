import { useEffect } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import { useDialog } from './Dialog.jsx';
import StarterKit from '@tiptap/starter-kit';
import BoldExtension from '@tiptap/extension-bold';
import ItalicExtension from '@tiptap/extension-italic';
import Link from '@tiptap/extension-link';

// Bold/Italic with `inclusive: false`. Defaults to `true` in TipTap, which
// means typing right at the boundary of a bold word inherits the bold
// mark — confusing in compose flows where templates have <strong> tags
// inline. Non-inclusive matches Google Docs / Word behaviour: a fresh
// click + type produces plain text even when the cursor lands next to a
// formatted word.
const NonInclusiveBold = BoldExtension.extend({ inclusive: false });
const NonInclusiveItalic = ItalicExtension.extend({ inclusive: false });
import {
  Bold,
  Italic,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  List,
  ListOrdered,
  Link as LinkIcon,
  Undo,
  Redo,
  Quote,
} from 'lucide-react';
import clsx from 'clsx';

function ToolbarButton({ active, disabled, onClick, title, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={clsx(
        'inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-600 transition disabled:opacity-40 dark:text-slate-300',
        active
          ? 'bg-emerald-500/15 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
          : 'hover:bg-slate-100 dark:hover:bg-slate-800',
      )}
    >
      {children}
    </button>
  );
}

export default function RichTextEditor({
  value,
  onChange,
  placeholder = 'Start typing…',
  minHeight = 140,
}) {
  const dialog = useDialog();
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3, 4] },
        // Disable StarterKit's built-in marks so we can swap in the
        // non-inclusive variants above.
        bold: false,
        italic: false,
      }),
      NonInclusiveBold,
      NonInclusiveItalic,
      Link.configure({
        openOnClick: false,
        HTMLAttributes: { class: 'text-emerald-600 underline' },
      }),
    ],
    content: value || '',
    editorProps: {
      attributes: {
        class: clsx(
          'prose-sm max-w-none px-3 py-2 focus:outline-none',
          'text-sm text-slate-800 dark:text-slate-200',
        ),
        'data-placeholder': placeholder,
      },
    },
    onUpdate: ({ editor }) => {
      const html = editor.getHTML();
      // TipTap emits "<p></p>" for empty — normalize to empty string for storage.
      onChange(html === '<p></p>' ? '' : html);
    },
  });

  // Keep editor in sync if `value` changes externally (e.g. switching products
  // in the drawer).
  useEffect(() => {
    if (!editor) return;
    if (value !== editor.getHTML()) {
      editor.commands.setContent(value || '', false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, value]);

  if (!editor) return null;

  const promptLink = async () => {
    const previous = editor.getAttributes('link').href || '';
    const url = await dialog.prompt({
      title: 'Add link',
      message: 'Enter a URL. Leave it empty to remove the link.',
      placeholder: 'https://…',
      defaultValue: previous,
      confirmLabel: 'Apply',
      type: 'url',
    });
    if (url === null) return; // cancelled
    if (url === '') {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
      return;
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
  };

  return (
    <div className="rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
      <div className="flex flex-wrap items-center gap-0.5 border-b border-slate-200 px-2 py-1 dark:border-slate-700">
        <ToolbarButton
          title="Bold (Ctrl+B)"
          active={editor.isActive('bold')}
          onClick={() => editor.chain().focus().toggleBold().run()}
        >
          <Bold size={13} />
        </ToolbarButton>
        <ToolbarButton
          title="Italic (Ctrl+I)"
          active={editor.isActive('italic')}
          onClick={() => editor.chain().focus().toggleItalic().run()}
        >
          <Italic size={13} />
        </ToolbarButton>
        <span className="mx-1 h-4 w-px bg-slate-200 dark:bg-slate-700" />
        <ToolbarButton
          title="Heading 1 — use sparingly, at most once per page (e.g. a blog post's own title)"
          active={editor.isActive('heading', { level: 1 })}
          onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
        >
          <Heading1 size={14} />
        </ToolbarButton>
        <ToolbarButton
          title="Heading 2"
          active={editor.isActive('heading', { level: 2 })}
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
        >
          <Heading2 size={14} />
        </ToolbarButton>
        <ToolbarButton
          title="Heading 3"
          active={editor.isActive('heading', { level: 3 })}
          onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
        >
          <Heading3 size={14} />
        </ToolbarButton>
        <ToolbarButton
          title="Heading 4"
          active={editor.isActive('heading', { level: 4 })}
          onClick={() => editor.chain().focus().toggleHeading({ level: 4 }).run()}
        >
          <Heading4 size={14} />
        </ToolbarButton>
        <span className="mx-1 h-4 w-px bg-slate-200 dark:bg-slate-700" />
        <ToolbarButton
          title="Bullet list"
          active={editor.isActive('bulletList')}
          onClick={() => editor.chain().focus().toggleBulletList().run()}
        >
          <List size={14} />
        </ToolbarButton>
        <ToolbarButton
          title="Numbered list"
          active={editor.isActive('orderedList')}
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
        >
          <ListOrdered size={14} />
        </ToolbarButton>
        <ToolbarButton
          title="Quote"
          active={editor.isActive('blockquote')}
          onClick={() => editor.chain().focus().toggleBlockquote().run()}
        >
          <Quote size={13} />
        </ToolbarButton>
        <ToolbarButton
          title="Link"
          active={editor.isActive('link')}
          onClick={promptLink}
        >
          <LinkIcon size={13} />
        </ToolbarButton>
        <span className="mx-1 h-4 w-px bg-slate-200 dark:bg-slate-700" />
        <ToolbarButton
          title="Undo (Ctrl+Z)"
          disabled={!editor.can().undo()}
          onClick={() => editor.chain().focus().undo().run()}
        >
          <Undo size={13} />
        </ToolbarButton>
        <ToolbarButton
          title="Redo (Ctrl+Shift+Z)"
          disabled={!editor.can().redo()}
          onClick={() => editor.chain().focus().redo().run()}
        >
          <Redo size={13} />
        </ToolbarButton>
      </div>
      <div
        className="overflow-y-auto"
        style={{ minHeight, maxHeight: minHeight * 3 }}
        onClick={() => editor.commands.focus()}
      >
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
