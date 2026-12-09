import type { CSSProperties } from 'react'
import type { Book } from './cue-3d-book-carousel-reading-mode'
import './book-cover.css'
/** Shared front face: exactly the same cover typography/images on the shelf and in authoring. */
export function BookCoverFace({ book }: { book: Book }) {
  return (
    <>
      {book.img ? (
        <img src={book.img} alt="" className="bc-cover-img" />
      ) : (
        <div className="bc-cover" style={{ color: book.textColor }}>
          {book.eyebrow && (
            <div className="bc-cover-eyebrow">{book.eyebrow}</div>
          )}
          <div className="bc-cover-title">{book.title}</div>
          {book.subtitle && (
            <div className="bc-cover-subtitle">{book.subtitle}</div>
          )}
          <div className="bc-cover-mark">DE Hub</div>
        </div>
      )}
      <div className="book-cover-shade" />
    </>
  )
}
export function BookCoverPreview({ book }: { book: Book }) {
  const vars = {
    '--cover-spine': `${book.spineW}px`,
    '--cover-tilt': `${book.rotZ ?? 0}deg`,
    '--cover-colour': book.color,
  } as CSSProperties
  return (
    <div
      className="book-cover-preview flex min-h-[410px] items-center justify-center px-12 py-8"
      role="img"
      aria-label={`Draft cover: ${book.title}`}
      style={vars}
    >
      <div className="book-cover-object" style={{ width: 240, height: book.h }}>
        <div className="book-cover-spine" style={{ width: book.spineW }} />
        <div className="book-cover-edge" style={{ width: book.spineW }} />
        <div className="book-cover-front" style={{ background: book.color }}>
          <BookCoverFace book={book} />
        </div>
      </div>
    </div>
  )
}
