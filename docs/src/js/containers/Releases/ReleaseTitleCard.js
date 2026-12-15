import React from 'react'
import styles from './Releases.scss'

export default function ReleaseTitleCard({ version, previousVersion }) {
    return (
        <span className={styles.titleCard} aria-hidden="true">
            <span className={styles.titleCardLabel}>Catalyst Core</span>
            <span className={styles.titleCardVersion}>{version}</span>
            {previousVersion && (
                <span className={styles.titleCardPrevious}>← {previousVersion}</span>
            )}
        </span>
    )
}
