# جرد نصوص الترجمة ar / ckb / en

> هذا الملف **مولَّد آلياً** بالتشغيل:
> `node artifacts/aani-social/scripts/i18n/inventory.mjs`.
> لا تُحرَّر جداوله يدوياً — عدّل الكود ثم أعد التشغيل.

## 1. المنهجية

- المصدر الوحيد للمفاتيح هو [ar.json](../src/i18n/locales/ar.json)، وهو اللغة
  الافتراضية و`fallbackLng = 'ar'`.
- الكردية السورانية (ckb) بالحروف العربية في [ckb.json](../src/i18n/locales/ckb.json)
  وتحتوي كل مفاتيح `ar.json` دون نقص، والإنجليزية في [en.json](../src/i18n/locales/en.json).
- الاتجاه: ar وckb من اليمين إلى اليسار (rtl)، وen من اليسار إلى اليمين (ltr).
- المفاتيح منظّمة في المجالات: common, navigation, settings, auth, onboarding,
  profile, feed, posts, comments, messages, stories, reels, search, notifications,
  privacy, errors, validation, success, admin, gifts, ads, payments, media, calls,
  support, legal.
- الاختبار الآلي [i18n.test.ts](../src/i18n/i18n.test.ts) يثبت تطابق المفاتيح،
  وعدم وجود قيم فارغة أو مفاتيح مكررة، والعربية الافتراضية، والحفظ والاستعادة،
  وتبديل الاتجاه، والأولوية (الاختيار المحلي ثم تفضيل الحساب ثم العربية)،
  وعدم تأثر بقية التفضيلات، وصيغ الجمع، والحروف الكردية الخاصة.

## 2. أرقام الجرد الحالية

- ملفات المصدر المفحوصة: 544
- الملفات المحوَّلة إلى مفاتيح i18n: 7
- مفاتيح i18n مستخدمة في الكود: 98 (موضع استدعاء: 102)
- نصوص عربية ثابتة ما زالت في المصدر: 5404

### أسباب الاستثناء (لا تُترجم)

| السبب | العدد | التوضيح |
|---|---|---|
| تعليق | 11608 | تعليق في الكود لا يراه المستخدم |
| سجل تقني (console) | 352 | نص تشخيصي في السجلات لا يظهر للمستخدم |
| قالب بريد/رابط | 3 | نص بريد يبقى عربياً لأنه يُرسل إلى فريق الدعم |

## 3. الملفات المحوَّلة إلى i18n

| الملف | مفاتيح مستخدمة | نصوص عربية متبقية في الملف |
|---|---|---|
| [App.tsx](../src/App.tsx) | 6 | 9 |
| [components/ProfileSettingsPreferences.tsx](../src/components/ProfileSettingsPreferences.tsx) | 46 | 3 |
| [components/shell/ShellBottomNav.tsx](../src/components/shell/ShellBottomNav.tsx) | 5 | 0 |
| [i18n/index.ts](../src/i18n/index.ts) | 0 | 0 |
| [main.tsx](../src/main.tsx) | 0 | 0 |
| [pages/not-found.tsx](../src/pages/not-found.tsx) | 4 | 0 |
| [pages/ProfilePage.tsx](../src/pages/ProfilePage.tsx) | 41 | 252 |

## 4. الملفات التي ما زالت تحتوي نصوصاً عربية ثابتة (مرتّبة بالعدد)

| الملف | القسم | عدد النصوص | محوَّل؟ |
|---|---|---|---|
| [pages/MessagesPage.tsx](../src/pages/MessagesPage.tsx) | messages | 333 | لا |
| [pages/ProfilePage.tsx](../src/pages/ProfilePage.tsx) | profile | 252 | نعم (جزئياً) |
| [features/admin-panel/components/console/AccountsSection.tsx](../src/features/admin-panel/components/console/AccountsSection.tsx) | admin | 124 | لا |
| [components/ProfileHighlightsManager.tsx](../src/components/ProfileHighlightsManager.tsx) | profile | 119 | لا |
| [features/admin-panel/console/format.ts](../src/features/admin-panel/console/format.ts) | admin | 116 | لا |
| [components/CallManager.tsx](../src/components/CallManager.tsx) | calls | 108 | لا |
| [components/shell/Shell.tsx](../src/components/shell/Shell.tsx) | common | 96 | لا |
| [modules/notification-diagnostics/diagnostics.causes.ts](../src/modules/notification-diagnostics/diagnostics.causes.ts) | notifications | 94 | لا |
| [modules/notification-diagnostics/diagnostics.collector.ts](../src/modules/notification-diagnostics/diagnostics.collector.ts) | notifications | 93 | لا |
| [features/admin-panel/components/console/ReportsSection.tsx](../src/features/admin-panel/components/console/ReportsSection.tsx) | admin | 82 | لا |
| [components/CommentsDrawer.tsx](../src/components/CommentsDrawer.tsx) | comments | 69 | لا |
| [modules/notification-diagnostics/diagnostics.push.ts](../src/modules/notification-diagnostics/diagnostics.push.ts) | notifications | 68 | لا |
| [components/ChatStickerPanel.tsx](../src/components/ChatStickerPanel.tsx) | messages | 67 | لا |
| [components/PopularityGiftsSheet.tsx](../src/components/PopularityGiftsSheet.tsx) | common | 64 | لا |
| [lib/mediaDiagnostics.ts](../src/lib/mediaDiagnostics.ts) | common | 64 | لا |
| [components/CreatePostModal.tsx](../src/components/CreatePostModal.tsx) | common | 60 | لا |
| [components/ImagePreviewModal.jsx](../src/components/ImagePreviewModal.jsx) | common | 60 | لا |
| [lib/appErrors.ts](../src/lib/appErrors.ts) | common | 58 | لا |
| [lib/storyFonts.ts](../src/lib/storyFonts.ts) | common | 55 | لا |
| [pages/AdminSandbox.tsx](../src/pages/AdminSandbox.tsx) | admin | 55 | لا |
| [pages/AuthPage.tsx](../src/pages/AuthPage.tsx) | auth | 55 | لا |
| [utils/mediaCompressor.ts](../src/utils/mediaCompressor.ts) | common | 55 | لا |
| [features/admin-panel/components/console/MessagesReviewSection.tsx](../src/features/admin-panel/components/console/MessagesReviewSection.tsx) | admin | 54 | لا |
| [components/NotificationsModal.tsx](../src/components/NotificationsModal.tsx) | notifications | 51 | لا |
| [modules/notification-diagnostics/diagnostics.config.ts](../src/modules/notification-diagnostics/diagnostics.config.ts) | notifications | 48 | لا |
| [components/ChatMediaPicker.tsx](../src/components/ChatMediaPicker.tsx) | messages | 47 | لا |
| [features/admin-panel/components/console/ContentSection.tsx](../src/features/admin-panel/components/console/ContentSection.tsx) | admin | 46 | لا |
| [components/FeedPostCard.tsx](../src/components/FeedPostCard.tsx) | feed | 45 | لا |
| [components/ReelSlide.tsx](../src/components/ReelSlide.tsx) | reels | 45 | لا |
| [components/ChatVideoRecorder.tsx](../src/components/ChatVideoRecorder.tsx) | messages | 44 | لا |
| [components/stories/useStoryViewerActions.ts](../src/components/stories/useStoryViewerActions.ts) | common | 44 | لا |
| [lib/storyFilters.ts](../src/lib/storyFilters.ts) | common | 44 | لا |
| [pages/SearchPage.tsx](../src/pages/SearchPage.tsx) | search | 43 | لا |
| [features/admin-panel/components/console/RolesSection.tsx](../src/features/admin-panel/components/console/RolesSection.tsx) | admin | 42 | لا |
| [lib/pushNotifications.ts](../src/lib/pushNotifications.ts) | common | 41 | لا |
| [features/admin-panel/permissions/catalog.ts](../src/features/admin-panel/permissions/catalog.ts) | admin | 40 | لا |
| [components/CommentItem.tsx](../src/components/CommentItem.tsx) | comments | 39 | لا |
| [features/admin-panel/services/console.ts](../src/features/admin-panel/services/console.ts) | admin | 39 | لا |
| [lib/publishDiagnostics.ts](../src/lib/publishDiagnostics.ts) | common | 39 | لا |
| [components/NearbyUsersSheet.tsx](../src/components/NearbyUsersSheet.tsx) | common | 37 | لا |
| [features/admin-panel/components/console/UsernamesSection.tsx](../src/features/admin-panel/components/console/UsernamesSection.tsx) | admin | 37 | لا |
| [hooks/usePosts.ts](../src/hooks/usePosts.ts) | common | 37 | لا |
| [components/SoundPickerSheet.tsx](../src/components/SoundPickerSheet.tsx) | common | 36 | لا |
| [components/VideoPreviewModal.tsx](../src/components/VideoPreviewModal.tsx) | common | 36 | لا |
| [features/admin-panel/components/console/AppealsSection.tsx](../src/features/admin-panel/components/console/AppealsSection.tsx) | admin | 36 | لا |
| [features/admin-panel/components/console/SoundLibrarySection.tsx](../src/features/admin-panel/components/console/SoundLibrarySection.tsx) | admin | 35 | لا |
| [modules/notification-diagnostics/diagnostics.supabase.ts](../src/modules/notification-diagnostics/diagnostics.supabase.ts) | notifications | 35 | لا |
| [components/StoryEditorTools.tsx](../src/components/StoryEditorTools.tsx) | stories | 30 | لا |
| [features/admin-panel/components/console/ProblemReportsSection.tsx](../src/features/admin-panel/components/console/ProblemReportsSection.tsx) | admin | 30 | لا |
| [components/account/AccountSettingsPanel.tsx](../src/components/account/AccountSettingsPanel.tsx) | common | 29 | لا |
| [lib/nearbyLocation.ts](../src/lib/nearbyLocation.ts) | common | 29 | لا |
| [components/SettingsModal.tsx](../src/components/SettingsModal.tsx) | common | 28 | لا |
| [components/ProfileStoryArchiveView.tsx](../src/components/ProfileStoryArchiveView.tsx) | profile | 27 | لا |
| [components/SharedPostPreview.tsx](../src/components/SharedPostPreview.tsx) | common | 27 | لا |
| [components/StoriesBar.tsx](../src/components/StoriesBar.tsx) | stories | 27 | لا |
| [lib/ads/adFailureDiagnostics.ts](../src/lib/ads/adFailureDiagnostics.ts) | ads | 27 | لا |
| [lib/nearbyLocationPolicy.ts](../src/lib/nearbyLocationPolicy.ts) | common | 27 | لا |
| [components/story/StoryErrorDiagnosticPanel.tsx](../src/components/story/StoryErrorDiagnosticPanel.tsx) | stories | 26 | لا |
| [features/qi-payments/components/QiPurchasesScreen.tsx](../src/features/qi-payments/components/QiPurchasesScreen.tsx) | payments | 26 | لا |
| [components/StoryCropOverlay.tsx](../src/components/StoryCropOverlay.tsx) | stories | 25 | لا |
| [features/qi-payments/model.ts](../src/features/qi-payments/model.ts) | payments | 25 | لا |
| [features/admin-panel/components/console/ConsoleShell.tsx](../src/features/admin-panel/components/console/ConsoleShell.tsx) | admin | 24 | لا |
| [features/core-accounts/roles/definitions.ts](../src/features/core-accounts/roles/definitions.ts) | common | 24 | لا |
| [lib/sandbox.ts](../src/lib/sandbox.ts) | common | 24 | لا |
| [features/admin-panel/services/rpc.ts](../src/features/admin-panel/services/rpc.ts) | admin | 23 | لا |
| [lib/storyUpload.ts](../src/lib/storyUpload.ts) | common | 23 | لا |
| [components/stories/useStoryCreationActions.ts](../src/components/stories/useStoryCreationActions.ts) | common | 22 | لا |
| [lib/globalErrorStore.ts](../src/lib/globalErrorStore.ts) | common | 22 | لا |
| [lib/notificationCopy.ts](../src/lib/notificationCopy.ts) | notifications | 22 | لا |
| [lib/uploadLedgerQueue.ts](../src/lib/uploadLedgerQueue.ts) | common | 22 | لا |
| [components/story/StoryViewersPanel.tsx](../src/components/story/StoryViewersPanel.tsx) | stories | 21 | لا |
| [features/admin-panel/components/console/DiagnosticsSection.tsx](../src/features/admin-panel/components/console/DiagnosticsSection.tsx) | admin | 21 | لا |
| [lib/ads/diagnostics.ts](../src/lib/ads/diagnostics.ts) | ads | 21 | لا |
| [modules/notification-diagnostics/diagnostics.permissions.ts](../src/modules/notification-diagnostics/diagnostics.permissions.ts) | notifications | 21 | لا |
| [components/MessagesDiagnosticUI.tsx](../src/components/MessagesDiagnosticUI.tsx) | common | 20 | لا |
| [components/story/TextOnlyStoryCanvas.tsx](../src/components/story/TextOnlyStoryCanvas.tsx) | stories | 20 | لا |
| [features/core-accounts/components/FounderPanel.tsx](../src/features/core-accounts/components/FounderPanel.tsx) | common | 20 | لا |
| [modules/notification-diagnostics/diagnostics.report.ts](../src/modules/notification-diagnostics/diagnostics.report.ts) | notifications | 20 | لا |
| [components/FollowRequestsSection.tsx](../src/components/FollowRequestsSection.tsx) | common | 19 | لا |
| [features/admin-panel/services/appealPolicy.ts](../src/features/admin-panel/services/appealPolicy.ts) | admin | 19 | لا |
| [modules/notification-diagnostics/NotificationDiagnostics.tsx](../src/modules/notification-diagnostics/NotificationDiagnostics.tsx) | notifications | 19 | لا |
| [components/StoryCreationEditor.tsx](../src/components/StoryCreationEditor.tsx) | stories | 18 | لا |
| [components/MessageAttachmentSheet.tsx](../src/components/MessageAttachmentSheet.tsx) | common | 17 | لا |
| [components/Skeletons.tsx](../src/components/Skeletons.tsx) | common | 17 | لا |
| [components/StoryComposerSheet.tsx](../src/components/StoryComposerSheet.tsx) | stories | 17 | لا |
| [components/share/ShareSheet.tsx](../src/components/share/ShareSheet.tsx) | common | 17 | لا |
| [components/stories/useStoriesData.ts](../src/components/stories/useStoriesData.ts) | common | 17 | لا |
| [features/admin-panel/components/console/FounderNumbersSection.tsx](../src/features/admin-panel/components/console/FounderNumbersSection.tsx) | admin | 17 | لا |
| [lib/chatVideo.ts](../src/lib/chatVideo.ts) | common | 17 | لا |
| [modules/notification-diagnostics/diagnostics.service-worker.ts](../src/modules/notification-diagnostics/diagnostics.service-worker.ts) | notifications | 17 | لا |
| [components/MediaPickerModal.jsx](../src/components/MediaPickerModal.jsx) | common | 16 | لا |
| [features/admin-panel/components/console/AuditSection.tsx](../src/features/admin-panel/components/console/AuditSection.tsx) | admin | 16 | لا |
| [lib/gifts.ts](../src/lib/gifts.ts) | gifts | 16 | لا |
| [lib/interactions/mutations.ts](../src/lib/interactions/mutations.ts) | common | 16 | لا |
| [modules/notification-diagnostics/diagnostics.engine.ts](../src/modules/notification-diagnostics/diagnostics.engine.ts) | notifications | 16 | لا |
| [components/GlobalErrorDiagnostics.tsx](../src/components/GlobalErrorDiagnostics.tsx) | errors | 15 | لا |
| [components/PublishErrorPanel.tsx](../src/components/PublishErrorPanel.tsx) | common | 15 | لا |
| [components/SavedPostsView.tsx](../src/components/SavedPostsView.tsx) | common | 15 | لا |
| [components/comments/CommentComposer.tsx](../src/components/comments/CommentComposer.tsx) | comments | 15 | لا |
| [components/gifts/GiftVisual.tsx](../src/components/gifts/GiftVisual.tsx) | gifts | 15 | لا |
| [features/core-accounts/components/OfficialComposer.tsx](../src/features/core-accounts/components/OfficialComposer.tsx) | common | 15 | لا |
| [lib/interactions/comments.ts](../src/lib/interactions/comments.ts) | common | 15 | لا |
| [modules/admin-broadcast/AdminBroadcastSection.tsx](../src/modules/admin-broadcast/AdminBroadcastSection.tsx) | common | 15 | لا |
| [components/StoryTextToolbar.tsx](../src/components/StoryTextToolbar.tsx) | stories | 14 | لا |
| [features/admin-panel/components/console/AdsSection.tsx](../src/features/admin-panel/components/console/AdsSection.tsx) | admin | 14 | لا |
| [features/admin-panel/console/sections.ts](../src/features/admin-panel/console/sections.ts) | admin | 14 | لا |
| [features/core-accounts/admin/service.ts](../src/features/core-accounts/admin/service.ts) | common | 14 | لا |
| [features/core-accounts/components/AdminDashboard.tsx](../src/features/core-accounts/components/AdminDashboard.tsx) | common | 14 | لا |
| [lib/fontPreferences.ts](../src/lib/fontPreferences.ts) | common | 14 | لا |
| [lib/postControls.ts](../src/lib/postControls.ts) | common | 14 | لا |
| [components/FollowButton.tsx](../src/components/FollowButton.tsx) | common | 13 | لا |
| [components/PostPrivacySheet.tsx](../src/components/PostPrivacySheet.tsx) | common | 13 | لا |
| [components/StickerStudio.tsx](../src/components/StickerStudio.tsx) | common | 13 | لا |
| [components/gifts/GoldenCrownGiftAnimation.tsx](../src/components/gifts/GoldenCrownGiftAnimation.tsx) | gifts | 13 | لا |
| [components/shell/UnifiedTopBar.tsx](../src/components/shell/UnifiedTopBar.tsx) | common | 13 | لا |
| [features/core-accounts/treasury-inventory/components/FinancialInventoryPage.tsx](../src/features/core-accounts/treasury-inventory/components/FinancialInventoryPage.tsx) | common | 13 | لا |
| [lib/profileFields.ts](../src/lib/profileFields.ts) | common | 13 | لا |
| [components/story/StoryHeader.tsx](../src/components/story/StoryHeader.tsx) | stories | 12 | لا |
| [features/admin-panel/components/console/ui.tsx](../src/features/admin-panel/components/console/ui.tsx) | admin | 12 | لا |
| [components/ChatPhotoEditor.tsx](../src/components/ChatPhotoEditor.tsx) | messages | 11 | لا |
| [components/ChatVideoMessage.tsx](../src/components/ChatVideoMessage.tsx) | messages | 11 | لا |
| [components/PasswordRecoverySheet.tsx](../src/components/PasswordRecoverySheet.tsx) | auth | 11 | لا |
| [components/StoryDmCard.tsx](../src/components/StoryDmCard.tsx) | stories | 11 | لا |
| [components/auth/ProfileFormFields.tsx](../src/components/auth/ProfileFormFields.tsx) | auth | 11 | لا |
| [features/admin-panel/components/suspension/SuspensionStatusPage.tsx](../src/features/admin-panel/components/suspension/SuspensionStatusPage.tsx) | admin | 11 | لا |
| [lib/nearbyLocationFlow.ts](../src/lib/nearbyLocationFlow.ts) | common | 11 | لا |
| [lib/oauthNativeCore.ts](../src/lib/oauthNativeCore.ts) | common | 11 | لا |
| [lib/profileCompletion.ts](../src/lib/profileCompletion.ts) | common | 11 | لا |
| [modules/notification-diagnostics/diagnostics.adapters.ts](../src/modules/notification-diagnostics/diagnostics.adapters.ts) | notifications | 11 | لا |
| [components/ChatImageMessage.tsx](../src/components/ChatImageMessage.tsx) | messages | 10 | لا |
| [components/ProfileRoseBadge.tsx](../src/components/ProfileRoseBadge.tsx) | profile | 10 | لا |
| [components/gifts/GoldenLionGiftAnimation.tsx](../src/components/gifts/GoldenLionGiftAnimation.tsx) | gifts | 10 | لا |
| [components/share/ShareMethodActions.tsx](../src/components/share/ShareMethodActions.tsx) | common | 10 | لا |
| [lib/adRewardRules.ts](../src/lib/adRewardRules.ts) | common | 10 | لا |
| [lib/messagesVoiceServer.ts](../src/lib/messagesVoiceServer.ts) | messages | 10 | لا |
| [lib/oauthRedirect.ts](../src/lib/oauthRedirect.ts) | common | 10 | لا |
| [App.tsx](../src/App.tsx) | common | 9 | نعم (جزئياً) |
| [components/EditPostSheet.tsx](../src/components/EditPostSheet.tsx) | common | 9 | لا |
| [components/HighlightCoverCropper.tsx](../src/components/HighlightCoverCropper.tsx) | common | 9 | لا |
| [components/LikesListSheet.tsx](../src/components/LikesListSheet.tsx) | common | 9 | لا |
| [components/PostCard.tsx](../src/components/PostCard.tsx) | common | 9 | لا |
| [components/StoryImageSticker.tsx](../src/components/StoryImageSticker.tsx) | stories | 9 | لا |
| [components/TwemojiText.tsx](../src/components/TwemojiText.tsx) | common | 9 | لا |
| [features/admin-panel/components/suspension/SuspensionAppealForm.tsx](../src/features/admin-panel/components/suspension/SuspensionAppealForm.tsx) | admin | 9 | لا |
| [features/core-accounts/official/service.ts](../src/features/core-accounts/official/service.ts) | common | 9 | لا |
| [features/core-accounts/treasury-inventory/access.ts](../src/features/core-accounts/treasury-inventory/access.ts) | common | 9 | لا |
| [features/core-accounts/types/account.ts](../src/features/core-accounts/types/account.ts) | common | 9 | لا |
| [lib/accountAuth.ts](../src/lib/accountAuth.ts) | common | 9 | لا |
| [lib/roseBadge.ts](../src/lib/roseBadge.ts) | common | 9 | لا |
| [lib/usernameRules.ts](../src/lib/usernameRules.ts) | common | 9 | لا |
| [pages/legal.tsx](../src/pages/legal.tsx) | common | 9 | لا |
| [components/CloseFriendsSheet.tsx](../src/components/CloseFriendsSheet.tsx) | common | 8 | لا |
| [components/SoundDetailSheet.tsx](../src/components/SoundDetailSheet.tsx) | common | 8 | لا |
| [components/StoryFilterBar.tsx](../src/components/StoryFilterBar.tsx) | stories | 8 | لا |
| [components/stories/StoriesStrip.tsx](../src/components/stories/StoriesStrip.tsx) | common | 8 | لا |
| [components/story/StoryReplyControls.tsx](../src/components/story/StoryReplyControls.tsx) | stories | 8 | لا |
| [features/admin-panel/console/menu.ts](../src/features/admin-panel/console/menu.ts) | admin | 8 | لا |
| [features/admin-panel/services/appealAttachments.ts](../src/features/admin-panel/services/appealAttachments.ts) | admin | 8 | لا |
| [lib/interactions/commentWrites.ts](../src/lib/interactions/commentWrites.ts) | common | 8 | لا |
| [lib/types.ts](../src/lib/types.ts) | common | 8 | لا |
| [components/PublishOptionsSheet.tsx](../src/components/PublishOptionsSheet.tsx) | common | 7 | لا |
| [components/profile/ProfileContentPreview.tsx](../src/components/profile/ProfileContentPreview.tsx) | common | 7 | لا |
| [features/admin-panel/console/reportTarget.ts](../src/features/admin-panel/console/reportTarget.ts) | admin | 7 | لا |
| [features/qi-payments/service.ts](../src/features/qi-payments/service.ts) | payments | 7 | لا |
| [lib/accountEmailChange.ts](../src/lib/accountEmailChange.ts) | common | 7 | لا |
| [lib/accountLifecycle.ts](../src/lib/accountLifecycle.ts) | common | 7 | لا |
| [lib/accountMfa.ts](../src/lib/accountMfa.ts) | common | 7 | لا |
| [lib/accountSessions.ts](../src/lib/accountSessions.ts) | common | 7 | لا |
| [lib/adRewardUi.ts](../src/lib/adRewardUi.ts) | common | 7 | لا |
| [modules/notification-diagnostics/edge/notification-diagnostics-test.ts](../src/modules/notification-diagnostics/edge/notification-diagnostics-test.ts) | notifications | 7 | لا |
| [components/GlobalErrorToast.tsx](../src/components/GlobalErrorToast.tsx) | errors | 6 | لا |
| [components/GoldCoin.tsx](../src/components/GoldCoin.tsx) | common | 6 | لا |
| [components/PostOptionsSheet.tsx](../src/components/PostOptionsSheet.tsx) | common | 6 | لا |
| [components/StoryMentionPicker.tsx](../src/components/StoryMentionPicker.tsx) | stories | 6 | لا |
| [components/UserIdentity.tsx](../src/components/UserIdentity.tsx) | common | 6 | لا |
| [components/stories/StoryReplyCard.tsx](../src/components/stories/StoryReplyCard.tsx) | common | 6 | لا |
| [features/admin-panel/components/console/AppealImageViewer.tsx](../src/features/admin-panel/components/console/AppealImageViewer.tsx) | admin | 6 | لا |
| [features/core-accounts/services/rbac.ts](../src/features/core-accounts/services/rbac.ts) | common | 6 | لا |
| [features/core-accounts/treasury-inventory/services/privateReport.ts](../src/features/core-accounts/treasury-inventory/services/privateReport.ts) | common | 6 | لا |
| [lib/messagesConversationMembership.ts](../src/lib/messagesConversationMembership.ts) | messages | 6 | لا |
| [pages/OnboardingPage.tsx](../src/pages/OnboardingPage.tsx) | onboarding | 6 | لا |
| [components/AaniWordmark.tsx](../src/components/AaniWordmark.tsx) | common | 5 | لا |
| [components/PostImagePreview.tsx](../src/components/PostImagePreview.tsx) | common | 5 | لا |
| [components/PostVideoPreview.tsx](../src/components/PostVideoPreview.tsx) | common | 5 | لا |
| [components/ProfileReelsPlayer.tsx](../src/components/ProfileReelsPlayer.tsx) | profile | 5 | لا |
| [components/PushNotificationsControl.tsx](../src/components/PushNotificationsControl.tsx) | common | 5 | لا |
| [components/ads/StoryAdOverlay.tsx](../src/components/ads/StoryAdOverlay.tsx) | ads | 5 | لا |
| [components/messages/ConversationComposerGate.tsx](../src/components/messages/ConversationComposerGate.tsx) | messages | 5 | لا |
| [features/admin-panel/components/suspension/SuspensionPendingPage.tsx](../src/features/admin-panel/components/suspension/SuspensionPendingPage.tsx) | admin | 5 | لا |
| [features/admin-panel/components/suspension/SuspensionResultPage.tsx](../src/features/admin-panel/components/suspension/SuspensionResultPage.tsx) | admin | 5 | لا |
| [features/profile-cinematic-entry/service.ts](../src/features/profile-cinematic-entry/service.ts) | profile | 5 | لا |
| [hooks/useAppSession.ts](../src/hooks/useAppSession.ts) | common | 5 | لا |
| [lib/accountPhoneAlias.ts](../src/lib/accountPhoneAlias.ts) | common | 5 | لا |
| [lib/ads/nativeFeed.ts](../src/lib/ads/nativeFeed.ts) | ads | 5 | لا |
| [lib/apiBase.ts](../src/lib/apiBase.ts) | common | 5 | لا |
| [lib/appShared.ts](../src/lib/appShared.ts) | common | 5 | لا |
| [lib/deviceTokens.ts](../src/lib/deviceTokens.ts) | common | 5 | لا |
| [lib/mediaAccess.ts](../src/lib/mediaAccess.ts) | common | 5 | لا |
| [lib/pushSignOut.ts](../src/lib/pushSignOut.ts) | common | 5 | لا |
| [lib/storyReplyMessages.ts](../src/lib/storyReplyMessages.ts) | common | 5 | لا |
| [lib/textScale.ts](../src/lib/textScale.ts) | common | 5 | لا |
| [lib/videoPoster.ts](../src/lib/videoPoster.ts) | common | 5 | لا |
| [modules/notification-diagnostics/diagnostics.firebase.ts](../src/modules/notification-diagnostics/diagnostics.firebase.ts) | notifications | 5 | لا |
| [pages/MfaChallengePage.tsx](../src/pages/MfaChallengePage.tsx) | common | 5 | لا |
| [components/CustomAllowedCommentersModal.tsx](../src/components/CustomAllowedCommentersModal.tsx) | common | 4 | لا |
| [components/FollowListView.tsx](../src/components/FollowListView.tsx) | common | 4 | لا |
| [components/PostAudioBadge.tsx](../src/components/PostAudioBadge.tsx) | common | 4 | لا |
| [components/PostHeaderIdentity.tsx](../src/components/PostHeaderIdentity.tsx) | common | 4 | لا |
| [components/UserSuggestionCard.tsx](../src/components/UserSuggestionCard.tsx) | search | 4 | لا |
| [components/share/ShareSheetHeader.tsx](../src/components/share/ShareSheetHeader.tsx) | common | 4 | لا |
| [components/shell/ShellTopBar.tsx](../src/components/shell/ShellTopBar.tsx) | common | 4 | لا |
| [components/stories/storiesData.ts](../src/components/stories/storiesData.ts) | common | 4 | لا |
| [features/admin-panel/components/AdminPanel.tsx](../src/features/admin-panel/components/AdminPanel.tsx) | admin | 4 | لا |
| [features/core-accounts/founder/service.ts](../src/features/core-accounts/founder/service.ts) | common | 4 | لا |
| [features/post-views/services/postViews.ts](../src/features/post-views/services/postViews.ts) | common | 4 | لا |
| [lib/authGate.ts](../src/lib/authGate.ts) | common | 4 | لا |
| [lib/messagesReportTarget.ts](../src/lib/messagesReportTarget.ts) | messages | 4 | لا |
| [lib/pushNative.ts](../src/lib/pushNative.ts) | common | 4 | لا |
| [lib/reportSubmit.ts](../src/lib/reportSubmit.ts) | common | 4 | لا |
| [components/MediaDiagnosticAlert.tsx](../src/components/MediaDiagnosticAlert.tsx) | common | 3 | لا |
| [components/ProfileSettingsPreferences.tsx](../src/components/ProfileSettingsPreferences.tsx) | profile | 3 | نعم (جزئياً) |
| [components/ads/PopularityAdBanner.tsx](../src/components/ads/PopularityAdBanner.tsx) | ads | 3 | لا |
| [components/comments/CommentMediaPicker.tsx](../src/components/comments/CommentMediaPicker.tsx) | comments | 3 | لا |
| [components/gifts/BlueGemGiftAnimation.tsx](../src/components/gifts/BlueGemGiftAnimation.tsx) | gifts | 3 | لا |
| [components/gifts/DoubleHeartsGiftAnimation.tsx](../src/components/gifts/DoubleHeartsGiftAnimation.tsx) | gifts | 3 | لا |
| [components/stories/useStoryViewerData.ts](../src/components/stories/useStoryViewerData.ts) | common | 3 | لا |
| [components/story/StoryMediaStage.tsx](../src/components/story/StoryMediaStage.tsx) | stories | 3 | لا |
| [features/admin-panel/console/appealAttachmentDisplay.ts](../src/features/admin-panel/console/appealAttachmentDisplay.ts) | admin | 3 | لا |
| [features/core-accounts/components/CoreAccountNav.tsx](../src/features/core-accounts/components/CoreAccountNav.tsx) | common | 3 | لا |
| [features/core-accounts/services/audit.ts](../src/features/core-accounts/services/audit.ts) | common | 3 | لا |
| [lib/chatVideoCompression.ts](../src/lib/chatVideoCompression.ts) | common | 3 | لا |
| [lib/chatVideoSend.ts](../src/lib/chatVideoSend.ts) | common | 3 | لا |
| [lib/onboardingPassword.ts](../src/lib/onboardingPassword.ts) | common | 3 | لا |
| [lib/userSuggestionsCore.ts](../src/lib/userSuggestionsCore.ts) | common | 3 | لا |
| [modules/admin-broadcast/adminBroadcast.ts](../src/modules/admin-broadcast/adminBroadcast.ts) | common | 3 | لا |
| [pages/FeedPage.tsx](../src/pages/FeedPage.tsx) | feed | 3 | لا |
| [components/ExpandablePostText.tsx](../src/components/ExpandablePostText.tsx) | common | 2 | لا |
| [components/ProfileFeedViewer.tsx](../src/components/ProfileFeedViewer.tsx) | profile | 2 | لا |
| [components/ads/AdFrame.tsx](../src/components/ads/AdFrame.tsx) | ads | 2 | لا |
| [components/ads/ReelAdSlide.tsx](../src/components/ads/ReelAdSlide.tsx) | ads | 2 | لا |
| [components/comments/CommentMediaPreview.tsx](../src/components/comments/CommentMediaPreview.tsx) | comments | 2 | لا |
| [components/comments/utils.ts](../src/components/comments/utils.ts) | comments | 2 | لا |
| [components/error-boundary.tsx](../src/components/error-boundary.tsx) | errors | 2 | لا |
| [components/share/ShareComposerFooter.tsx](../src/components/share/ShareComposerFooter.tsx) | common | 2 | لا |
| [components/story/StoryCreatorModesBar.tsx](../src/components/story/StoryCreatorModesBar.tsx) | stories | 2 | لا |
| [features/admin-panel/components/SuspensionScreen.tsx](../src/features/admin-panel/components/SuspensionScreen.tsx) | admin | 2 | لا |
| [features/core-accounts/admin/guard.ts](../src/features/core-accounts/admin/guard.ts) | common | 2 | لا |
| [features/core-accounts/founder/guard.ts](../src/features/core-accounts/founder/guard.ts) | common | 2 | لا |
| [features/core-accounts/official/guard.ts](../src/features/core-accounts/official/guard.ts) | common | 2 | لا |
| [features/core-accounts/types/audit.ts](../src/features/core-accounts/types/audit.ts) | common | 2 | لا |
| [i18n/config.ts](../src/i18n/config.ts) | common | 2 | لا |
| [lib/interactions/commentInsert.ts](../src/lib/interactions/commentInsert.ts) | common | 2 | لا |
| [lib/interactions/hydration.ts](../src/lib/interactions/hydration.ts) | common | 2 | لا |
| [lib/mediaFailure.ts](../src/lib/mediaFailure.ts) | common | 2 | لا |
| [lib/onboarding.ts](../src/lib/onboarding.ts) | common | 2 | لا |
| [lib/phoneLoginSession.ts](../src/lib/phoneLoginSession.ts) | common | 2 | لا |
| [lib/pushForeground.ts](../src/lib/pushForeground.ts) | common | 2 | لا |
| [lib/supabase.ts](../src/lib/supabase.ts) | common | 2 | لا |
| [lib/userSuggestions.ts](../src/lib/userSuggestions.ts) | common | 2 | لا |
| [lib/usernameAvailability.ts](../src/lib/usernameAvailability.ts) | common | 2 | لا |
| [modules/notification-diagnostics/diagnostics.security.ts](../src/modules/notification-diagnostics/diagnostics.security.ts) | notifications | 2 | لا |
| [pages/ReelsPage.tsx](../src/pages/ReelsPage.tsx) | reels | 2 | لا |
| [components/AaniBrandLogo.tsx](../src/components/AaniBrandLogo.tsx) | common | 1 | لا |
| [components/AdPrivacyOptionsButton.tsx](../src/components/AdPrivacyOptionsButton.tsx) | common | 1 | لا |
| [components/ChatStickerMessage.tsx](../src/components/ChatStickerMessage.tsx) | messages | 1 | لا |
| [components/DefaultAvatar.tsx](../src/components/DefaultAvatar.tsx) | common | 1 | لا |
| [components/EarnFreeAdButton.tsx](../src/components/EarnFreeAdButton.tsx) | common | 1 | لا |
| [components/EmptyState.tsx](../src/components/EmptyState.tsx) | common | 1 | لا |
| [components/FeedReelViewer.tsx](../src/components/FeedReelViewer.tsx) | reels | 1 | لا |
| [components/PostMetadataChips.tsx](../src/components/PostMetadataChips.tsx) | common | 1 | لا |
| [components/RouteNotFound.tsx](../src/components/RouteNotFound.tsx) | common | 1 | لا |
| [components/SignedMedia.tsx](../src/components/SignedMedia.tsx) | common | 1 | لا |
| [components/StoryExpirySlider.tsx](../src/components/StoryExpirySlider.tsx) | stories | 1 | لا |
| [components/StoryViewer.tsx](../src/components/StoryViewer.tsx) | stories | 1 | لا |
| [components/VerifiedBadge.tsx](../src/components/VerifiedBadge.tsx) | common | 1 | لا |
| [components/ads/NativeAdFrame.tsx](../src/components/ads/NativeAdFrame.tsx) | ads | 1 | لا |
| [components/branding/aaniWelcomeTimeline.ts](../src/components/branding/aaniWelcomeTimeline.ts) | common | 1 | لا |
| [components/comments/CommentMentionSuggestions.tsx](../src/components/comments/CommentMentionSuggestions.tsx) | comments | 1 | لا |
| [components/comments/CommentsList.tsx](../src/components/comments/CommentsList.tsx) | comments | 1 | لا |
| [components/gifts/TripleStarsGiftAnimation.tsx](../src/components/gifts/TripleStarsGiftAnimation.tsx) | gifts | 1 | لا |
| [components/share/ShareRecipientList.tsx](../src/components/share/ShareRecipientList.tsx) | common | 1 | لا |
| [components/shell/AaniRefreshIndicator.tsx](../src/components/shell/AaniRefreshIndicator.tsx) | common | 1 | لا |
| [features/admin-panel/components/suspension/SuspensionIdentity.tsx](../src/features/admin-panel/components/suspension/SuspensionIdentity.tsx) | admin | 1 | لا |
| [features/admin-panel/hooks/useMySuspension.ts](../src/features/admin-panel/hooks/useMySuspension.ts) | admin | 1 | لا |
| [features/core-accounts/components/RoleGate.tsx](../src/features/core-accounts/components/RoleGate.tsx) | common | 1 | لا |
| [lib/ads/adDiagnosticSanitize.ts](../src/lib/ads/adDiagnosticSanitize.ts) | ads | 1 | لا |
| [lib/ads/popularityBanner.ts](../src/lib/ads/popularityBanner.ts) | ads | 1 | لا |
| [lib/callAudioRoute.ts](../src/lib/callAudioRoute.ts) | calls | 1 | لا |
| [lib/errorRedaction.ts](../src/lib/errorRedaction.ts) | common | 1 | لا |
| [lib/interactions/saved.ts](../src/lib/interactions/saved.ts) | common | 1 | لا |
| [lib/mediaProbe.ts](../src/lib/mediaProbe.ts) | common | 1 | لا |
| [lib/messagesPartnerSuspension.ts](../src/lib/messagesPartnerSuspension.ts) | messages | 1 | لا |
| [lib/messagesRealtimeEvents.ts](../src/lib/messagesRealtimeEvents.ts) | messages | 1 | لا |
| [lib/mfaGateController.ts](../src/lib/mfaGateController.ts) | common | 1 | لا |
| [lib/mfaGateReader.ts](../src/lib/mfaGateReader.ts) | common | 1 | لا |
| [lib/sounds.ts](../src/lib/sounds.ts) | common | 1 | لا |
| [lib/textLayout.ts](../src/lib/textLayout.ts) | common | 1 | لا |
| [lib/walletBalanceStore.ts](../src/lib/walletBalanceStore.ts) | common | 1 | لا |
| [modules/admin-broadcast/AdminBroadcastBubble.tsx](../src/modules/admin-broadcast/AdminBroadcastBubble.tsx) | common | 1 | لا |
| [modules/notification-diagnostics/NotificationDiagnosticsPage.tsx](../src/modules/notification-diagnostics/NotificationDiagnosticsPage.tsx) | notifications | 1 | لا |
| [pages/QiPurchasesPage.tsx](../src/pages/QiPurchasesPage.tsx) | payments | 1 | لا |

## 5. المفاتيح المستخدمة في الكود

| المفتاح | الملفات |
|---|---|
| `common.retry` | App.tsx |
| `common.send` | pages/ProfilePage.tsx |
| `common.sending` | pages/ProfilePage.tsx |
| `errors.goHome` | pages/not-found.tsx |
| `errors.notFoundDescription` | pages/not-found.tsx |
| `errors.notFoundTitle` | pages/not-found.tsx |
| `errors.offlinePreview` | App.tsx |
| `errors.offlinePreviewNote` | App.tsx |
| `errors.sessionRestore` | App.tsx |
| `errors.signInAgain` | pages/not-found.tsx |
| `navigation.feed` | components/shell/ShellBottomNav.tsx |
| `navigation.messages` | components/shell/ShellBottomNav.tsx |
| `navigation.profile` | components/shell/ShellBottomNav.tsx |
| `navigation.reels` | components/shell/ShellBottomNav.tsx |
| `navigation.search` | components/shell/ShellBottomNav.tsx |
| `settings.aboutApp` | pages/ProfilePage.tsx |
| `settings.accountPrivacy` | pages/ProfilePage.tsx |
| `settings.accountSettings` | pages/ProfilePage.tsx |
| `settings.admin` | pages/ProfilePage.tsx |
| `settings.appearance` | pages/ProfilePage.tsx |
| `settings.appearanceLabel` | components/ProfileSettingsPreferences.tsx |
| `settings.appearanceNote` | components/ProfileSettingsPreferences.tsx |
| `settings.arabicDescription` | components/ProfileSettingsPreferences.tsx |
| `settings.arabicLabel` | components/ProfileSettingsPreferences.tsx |
| `settings.archive` | pages/ProfilePage.tsx |
| `settings.backToPreviousPage` | pages/ProfilePage.tsx |
| `settings.backToPreviousScreen` | pages/ProfilePage.tsx |
| `settings.billingHistory` | pages/ProfilePage.tsx |
| `settings.buyCoins` | pages/ProfilePage.tsx |
| `settings.closeSettings` | pages/ProfilePage.tsx |
| `settings.contentActivity` | pages/ProfilePage.tsx |
| `settings.darkMode` | components/ProfileSettingsPreferences.tsx |
| `settings.darkModeDescription` | components/ProfileSettingsPreferences.tsx |
| `settings.dataSaver` | components/ProfileSettingsPreferences.tsx |
| `settings.dataSaverDescription` | components/ProfileSettingsPreferences.tsx |
| `settings.editProfile` | pages/ProfilePage.tsx |
| `settings.englishDescription` | components/ProfileSettingsPreferences.tsx |
| `settings.englishLabel` | components/ProfileSettingsPreferences.tsx |
| `settings.faq` | pages/ProfilePage.tsx |
| `settings.faqA1` | pages/ProfilePage.tsx |
| `settings.faqA2` | pages/ProfilePage.tsx |
| `settings.faqA3` | pages/ProfilePage.tsx |
| `settings.faqDescription` | pages/ProfilePage.tsx |
| `settings.faqQ1` | pages/ProfilePage.tsx |
| `settings.faqQ2` | pages/ProfilePage.tsx |
| `settings.faqQ3` | pages/ProfilePage.tsx |
| `settings.financialReport` | pages/ProfilePage.tsx |
| `settings.fontDefaultNote` | components/ProfileSettingsPreferences.tsx |
| `settings.fontGroupLabel` | components/ProfileSettingsPreferences.tsx |
| `settings.fontNote` | components/ProfileSettingsPreferences.tsx |
| `settings.fontOptionLabel` | components/ProfileSettingsPreferences.tsx |
| `settings.fontPreviewWord` | components/ProfileSettingsPreferences.tsx |
| `settings.fontResetToast` | components/ProfileSettingsPreferences.tsx |
| `settings.fontSaveFailedNotice` | components/ProfileSettingsPreferences.tsx |
| `settings.fontSaveFailedResetNotice` | components/ProfileSettingsPreferences.tsx |
| `settings.fontSaveFailedResetSessionNotice` | components/ProfileSettingsPreferences.tsx |
| `settings.fontSaveFailedSessionNotice` | components/ProfileSettingsPreferences.tsx |
| `settings.fontSavedToast` | components/ProfileSettingsPreferences.tsx |
| `settings.fontSizeDefault` | components/ProfileSettingsPreferences.tsx |
| `settings.fontSizeLabel` | components/ProfileSettingsPreferences.tsx |
| `settings.fontSizeLarge` | components/ProfileSettingsPreferences.tsx |
| `settings.fontSizeSmall` | components/ProfileSettingsPreferences.tsx |
| `settings.fontSizeUnit` | components/ProfileSettingsPreferences.tsx |
| `settings.fontSyncFailed` | components/ProfileSettingsPreferences.tsx |
| `settings.fontTitle` | components/ProfileSettingsPreferences.tsx |
| `settings.fontsAndSize` | pages/ProfilePage.tsx |
| `settings.free` | pages/ProfilePage.tsx |
| `settings.hdQuality` | components/ProfileSettingsPreferences.tsx |
| `settings.hdQualityDescription` | components/ProfileSettingsPreferences.tsx |
| `settings.helpCenter` | pages/ProfilePage.tsx |
| `settings.kurdishDescription` | components/ProfileSettingsPreferences.tsx |
| `settings.kurdishLabel` | components/ProfileSettingsPreferences.tsx |
| `settings.language` | pages/ProfilePage.tsx |
| `settings.languageLabel` | components/ProfileSettingsPreferences.tsx |
| `settings.languageNote` | components/ProfileSettingsPreferences.tsx |
| `settings.languageSaved` | components/ProfileSettingsPreferences.tsx |
| `settings.languageSyncFailed` | components/ProfileSettingsPreferences.tsx |
| `settings.manageSubscriptions` | pages/ProfilePage.tsx |
| `settings.mediaQuality` | pages/ProfilePage.tsx |
| `settings.mediaQualityLabel` | components/ProfileSettingsPreferences.tsx |
| `settings.mediaQualityNote` | components/ProfileSettingsPreferences.tsx |
| `settings.notifications` | pages/ProfilePage.tsx |
| `settings.notificationsNote` | components/ProfileSettingsPreferences.tsx |
| `settings.permissionChecking` | components/ProfileSettingsPreferences.tsx |
| `settings.permissionLabel` | components/ProfileSettingsPreferences.tsx |
| `settings.preferencesMedia` | pages/ProfilePage.tsx |
| `settings.preferencesSyncFailed` | components/ProfileSettingsPreferences.tsx |
| `settings.privacy` | pages/ProfilePage.tsx |
| `settings.privacyPolicyTerms` | pages/ProfilePage.tsx |
| `settings.reportProblem` | pages/ProfilePage.tsx |
| `settings.reportProblemDescription` | pages/ProfilePage.tsx |
| `settings.restoreDefaults` | components/ProfileSettingsPreferences.tsx |
| `settings.saveFontApply` | components/ProfileSettingsPreferences.tsx |
| `settings.savedItems` | pages/ProfilePage.tsx |
| `settings.signOut` | App.tsx, pages/ProfilePage.tsx |
| `settings.subscriptions` | pages/ProfilePage.tsx |
| `settings.supportInfo` | pages/ProfilePage.tsx |
| `settings.supportIntro` | pages/ProfilePage.tsx |

## 6. قائمة النصوص العربية الثابتة الباقية (تفصيل كامل)

<details><summary>5404 نصاً — المسار والنص والقسم والنوع وحالة ckb وسبب الاستثناء</summary>

| المسار | السطر | النص | المفتاح | القسم | ثابت/ديناميكي | حالة ckb | سبب الاستثناء |
|---|---|---|---|---|---|---|---|
| App.tsx | 651 | {/* فتح العنصر المبلّغ عنه من لوحة الإدارة: مستمع واحد يُوجّه الأنواع | — | common | ثابت (JSX) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| App.tsx | 652 | إلى المسارات القائمة (منشور/ريل/قصة/حساب/تعليق)، ولا يمنح صلاحية. */} | — | common | ثابت (JSX) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| App.tsx | 655 | {/* تركيب عادي لكل مسار: الصفحة تُفك عند مغادرتها وتُركّب عند العودة. | — | common | ثابت (JSX) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| App.tsx | 656 | أُعيد هذا السلوك بعد أن كان Keep-Alive يُخفي الصفحات ويُوقف | — | common | ثابت (JSX) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| App.tsx | 657 | وسائطها، فكانت المنشورات والصور والفيديو والريلز تختفي بعد | — | common | ثابت (JSX) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| App.tsx | 658 | التنقل بين التبويبات. */} | — | common | ثابت (JSX) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| App.tsx | 730 | {/* بلا path: يُطابق كل شيء، فلا يُعرض إلا إذا لم يطابق أي مسار أعلاه. */} | — | common | ثابت (JSX) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| App.tsx | 747 | {/* رابط استعادة كلمة المرور من البريد: تعيين الكلمة بلا تسجيل خروج. */} | — | common | ثابت (JSX) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| App.tsx | 759 | {/* تشخيص فشل النشر في الإنتاج: زر يظهر بعد أول فشل، ولوحة تفاصيل مع نسخ. */} | — | common | ثابت (JSX) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| components/AaniBrandLogo.tsx | 34 | آني - Aani | — | common | ثابت | الملف غير محوَّل |  |
| components/AaniWordmark.tsx | 47 | آني - Ani | — | common | ثابت | الملف غير محوَّل |  |
| components/AaniWordmark.tsx | 65 | {/* قصّ الطرف العلوي للعمود الأوسط السفلي من A (المستطيل الأسود في المصدر) | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/AaniWordmark.tsx | 66 | يصير فراغاً شفافاً، فلا تظهر كتلة سوداء على خلفية الهيدر. */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/AaniWordmark.tsx | 86 | {/* A: الخط المرجعي من المصدر + القبعة، والقصّ من الـmask. */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/AaniWordmark.tsx | 116 | {/* n ثم i: مساران مخصّصان بنفس سماكة A وطرفيه المستديرين. */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/AdPrivacyOptionsButton.tsx | 45 | خيارات خصوصية الإعلانات | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/CallManager.tsx | 441 | [calls] تعذر تحويل مخرج الصوت: | — | calls | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CallManager.tsx | 524 | بيانات المكالمة غير مكتملة. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 543 | تعذر حفظ مرشح الاتصال على الخادم. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 555 | لا يمكن إجراء مكالمة مع هذا الحساب. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 557 | تعذر إرسال إشارة المكالمة. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 598 | [calls] تعذر إرسال إنهاء المكالمة: | — | calls | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CallManager.tsx | 612 | [calls] تعذر إرسال إنهاء المكالمة: | — | calls | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CallManager.tsx | 678 | [calls] تعذر إضافة مرشح اتصال مبكر: | — | calls | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CallManager.tsx | 716 | [calls] تعذر إضافة مرشح اتصال: | — | calls | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CallManager.tsx | 738 | [calls] تعذر قراءة مرشحات المكالمة من الخادم: | — | calls | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CallManager.tsx | 749 | [calls] تعذر قراءة مرشحات المكالمة من الخادم: | — | calls | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CallManager.tsx | 771 | [calls] تعذر إرسال مرشح اتصال: | — | calls | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CallManager.tsx | 801 | انقطع الاتصال. حاول إجراء المكالمة مرة أخرى. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 818 | [calls] تعذر جلب ملف صاحب المكالمة: | — | calls | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CallManager.tsx | 823 | [calls] تعذر جلب ملف صاحب المكالمة: | — | calls | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CallManager.tsx | 852 | [calls] تعذر حفظ جلسة المكالمة على الخادم: | — | calls | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CallManager.tsx | 857 | [calls] جلسة المكالمة المحفوظة ناقصة أو غير مطابقة. | — | calls | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CallManager.tsx | 862 | [calls] تعذر حفظ جلسة المكالمة على الخادم: | — | calls | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CallManager.tsx | 885 | [calls] تعذر قبول جلسة المكالمة على الخادم: | — | calls | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CallManager.tsx | 960 | [calls] تعذر قراءة جلسات المكالمات النشطة: | — | calls | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CallManager.tsx | 965 | [calls] تعذر قراءة جلسات المكالمات النشطة: | — | calls | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CallManager.tsx | 1071 | [calls] تعذر إرسال إشارة انشغال المكالمة: | — | calls | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CallManager.tsx | 1089 | تعذر إنشاء إجابة تحديث الفيديو. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1097 | [calls] تعذر التفاوض على مسار الفيديو: | — | calls | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CallManager.tsx | 1098 | تعذر تفعيل الفيديو لدى الطرف الآخر. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1105 | [calls] تعذر تأكيد رنين المكالمة: | — | calls | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CallManager.tsx | 1119 | [calls] تعذر إرسال إشارة انشغال المكالمة: | — | calls | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CallManager.tsx | 1152 | [calls] تعذر تأكيد رنين المكالمة: | — | calls | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CallManager.tsx | 1176 | لم يتم قبول المكالمة. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1182 | المستخدم مشغول بمكالمة أخرى. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1186 | تعذر على الطرف الآخر السماح باستخدام الميكروفون أو الكاميرا. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1210 | [calls] تعذر تطبيق إجابة المكالمة: | — | calls | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CallManager.tsx | 1211 | تعذر إنشاء الاتصال. حاول مرة أخرى. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1329 | تعذر الاتصال بخدمة المكالمات الفورية. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1343 | افتح محادثة مع الشخص الذي تريد الاتصال به أولاً. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1350 | لديك مكالمة جارية بالفعل. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1359 | تعذر التحقق من حالة الحظر. حاول مرة أخرى. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1363 | لا يمكن إجراء مكالمة مع هذا الحساب. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1426 | تعذر إنشاء عرض المكالمة. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1441 | تعذر حفظ مرشحات الاتصال على الخادم. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1460 | تعذر حفظ جلسة المكالمة على الخادم. تحقق من الاتصال ثم حاول مرة أخرى. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1475 | يرجى السماح بالوصول إلى الميكروفون أو الكاميرا من إعدادات المتصفح لإجراء المكالمة. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1477 | [calls] تعذر بدء المكالمة: | — | calls | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CallManager.tsx | 1478 | خدمة المكالمات | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1480 | تعذر بدء المكالمة. تحقق من الأذونات واتصال الإنترنت ثم حاول مرة أخرى. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1499 | تعذر التحقق من حالة الحظر. حاول مرة أخرى. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1504 | لا يمكن إجراء مكالمة مع هذا الحساب. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1557 | تعذر إنشاء إجابة المكالمة. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1566 | انتهت المكالمة أو لم تعد موجودة. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1569 | لا تملك صلاحية قبول هذه المكالمة. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1572 | تعذر قبول المكالمة على الخادم. تحقق من الاتصال ثم حاول مرة أخرى. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1598 | تعذر حفظ مرشحات الاتصال على الخادم. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1617 | يرجى السماح بالوصول إلى الميكروفون أو الكاميرا من إعدادات المتصفح لقبول المكالمة. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1619 | [calls] تعذر قبول المكالمة: | — | calls | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CallManager.tsx | 1620 | تعذر قبول المكالمة. تحقق من الأذونات واتصال الإنترنت ثم حاول مرة أخرى. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1639 | [calls] تعذر إرسال رفض المكالمة: | — | calls | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CallManager.tsx | 1682 | [calls] تعذر فصل مسار الفيديو قبل إيقاف الكاميرا: | — | calls | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CallManager.tsx | 1708 | لا يمكن تحديث اتصال الفيديو أثناء تفاوض آخر. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1733 | تعذر إنشاء عرض الفيديو. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1752 | [calls] تعذر التراجع عن تحديث الفيديو: | — | calls | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CallManager.tsx | 1764 | [calls] تعذر تشغيل كاميرا المكالمة: | — | calls | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CallManager.tsx | 1766 | يرجى السماح بالوصول إلى الكاميرا من إعدادات المتصفح لتشغيل الفيديو. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1767 | تعذر تشغيل الكاميرا. تحقق من الأذونات واتصال الإنترنت ثم حاول مرة أخرى. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1794 | تعذر العثور على مسار الفيديو الحالي. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1817 | [calls] تعذر قلب كاميرا المكالمة: | — | calls | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CallManager.tsx | 1819 | يرجى السماح بالوصول إلى الكاميرا لقلب اتجاه الفيديو. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1820 | تعذر قلب الكاميرا. تحقق من دعم الكاميرا الخلفية ثم حاول مرة أخرى. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1837 | تعذر تحويل مخرج الصوت. تحقق من إعدادات الصوت ثم حاول مرة أخرى. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1848 | [calls] تعذر تحويل مخرج الصوت: | — | calls | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CallManager.tsx | 1849 | تعذر تحويل مخرج الصوت. حاول مرة أخرى. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1928 | افتح محادثة مع الشخص الذي تريد الاتصال به أولاً. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1932 | لديك مكالمة جارية بالفعل. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 1961 | انتهت المكالمة الواردة أو لم تعد متاحة. | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 2307 | إغلاق | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 2331 | مكالمة فيديو | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 2331 | مكالمة صوتية | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 2373 | تصغير المكالمة | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 2385 | فيديو الطرف الآخر | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 2398 | الفيديو المحلي، اسحب لتحريكه واضغط مرتين لتغيير الحجم | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 2437 | تم إنهاء المكالمة | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 2438 | تم رفض المكالمة | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 2439 | لا يوجد رد... | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 2440 | خط مشغول... | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 2442 | يرن... | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 2442 | جاري الاتصال... | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 2444 | جاري التوصيل | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 2445 | مكالمة ${callState.mode === 'video' ? 'فيديو' : 'صوتية'} واردة | — | calls | ديناميكي (template) | الملف غير محوَّل |  |
| components/CallManager.tsx | 2448 | مدة المكالمة ${activeDuration} | — | calls | ديناميكي (template) | الملف غير محوَّل |  |
| components/CallManager.tsx | 2477 | تم إنهاء المكالمة | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 2477 | المكالمة متصلة | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 2480 | مدة المكالمة ${activeDuration} | — | calls | ديناميكي (template) | الملف غير محوَّل |  |
| components/CallManager.tsx | 2481 | مدة المكالمة ${activeDuration} | — | calls | ديناميكي (template) | الملف غير محوَّل |  |
| components/CallManager.tsx | 2484 | الفيديو المحلي | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 2492 | الفيديو المحلي | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 2497 | رفض المكالمة | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 2498 | قبول المكالمة | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 2502 | إلغاء كتم الصوت | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 2502 | كتم الصوت | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 2503 | إلغاء الاتصال | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 2507 | إلغاء كتم الصوت | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 2507 | كتم الصوت | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 2508 | تشغيل الكاميرا | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 2508 | إيقاف الكاميرا | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 2509 | التبديل إلى الكاميرا الخلفية | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 2509 | التبديل إلى الكاميرا الأمامية | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 2510 | إيقاف مكبر الصوت | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 2510 | تشغيل مكبر الصوت | — | calls | ثابت | الملف غير محوَّل |  |
| components/CallManager.tsx | 2511 | إنهاء المكالمة | — | calls | ثابت | الملف غير محوَّل |  |
| components/ChatImageMessage.tsx | 129 | تعذر تجهيز الصورة. تحقق من الاتصال وحاول مرة أخرى. | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatImageMessage.tsx | 144 | تعذر تحميل الصورة المؤقتة | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatImageMessage.tsx | 167 | تعذر تحميل الصورة المؤقتة بأمان. حاول مرة أخرى. | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatImageMessage.tsx | 237 | عرض الصورة المؤقتة | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatImageMessage.tsx | 246 | عرض الصورة ${index + 1} | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| components/ChatImageMessage.tsx | 247 | صورة مرسلة ${index + 1} | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| components/ChatImageMessage.tsx | 259 | عرض الصورة | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatImageMessage.tsx | 264 | إغلاق الصورة | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatImageMessage.tsx | 266 | جارٍ تحميل الصورة | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatImageMessage.tsx | 276 | صورة مؤقتة | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 84 | جارٍ إرسال الوسائط... | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 122 | اختر صورة بصيغة مدعومة. | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 122 | اختر فيديو بصيغة مدعومة. | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 128 | يمكن تحديد ${MAX_SELECTED_MEDIA} عناصر كحد أقصى. | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 153 | يمكن تحديد ${MAX_SELECTED_MEDIA} عناصر كحد أقصى. | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 182 | تعذر إرسال الوسائط لأن المحادثة أو قاعدة البيانات غير جاهزة. | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 204 | [messages] تعذر تجهيز معاينة الوسائط المحلية: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ChatMediaPicker.tsx | 205 | تعذر عرض معاينة الوسائط. حاول اختيارها مرة أخرى. | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 247 | الملف المضغوط مفقود. | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 258 | حجم بيانات الوسائط كبير جداً. قلل عدد العناصر وحاول مرة أخرى. | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 300 | تم إرسال الوسائط | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 308 | [messages] تعذر إرسال الوسائط: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ChatMediaPicker.tsx | 309 | تعذر إرسال الوسائط. تحقق من الاتصال وحاول مرة أخرى. | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 317 | تعذر إرسال الفيديو لأن المحادثة غير جاهزة. | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 367 | تم إرسال الفيديو | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 376 | تم إرسال الفيديو | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 382 | [messages] تعذر إرسال الفيديو المسجل: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ChatMediaPicker.tsx | 383 | تعذر إرسال الفيديو. حاول مرة أخرى. | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 397 | {/* المدخلان مركّبان دائماً (مخفيان): الضغط عليهما من حدث فتح المنتقي | — | messages | ثابت (JSX) | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 398 | نفسه يفتح منتقي النظام مباشرة، فلا تُبقى شاشة وسيطة بزر «فتح المعرض». */} | — | messages | ثابت (JSX) | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 403 | اختيار الوسائط | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 405 | أدوات اختيار الوسائط | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 406 | الصور | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 406 | الصور | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 409 | الفيديو | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 409 | الفيديو | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 412 | الكاميرا | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 412 | الكاميرا | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 416 | إغلاق منتقي الوسائط | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 420 | الصور المحددة من الجهاز | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 424 | إلغاء تحديد الصورة ${index + 1} | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 424 | تحديد الصورة ${index + 1} | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 425 | صورة من الجهاز | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 432 | إضافة صور من الجهاز | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 432 | اختيار صور من الجهاز | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 436 | الفيديوهات المحددة من الجهاز | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 440 | إلغاء تحديد الفيديو ${index + 1} | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 440 | تحديد الفيديو ${index + 1} | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 442 | مدة الفيديو | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 452 | إضافة فيديوهات من الجهاز | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 452 | اختيار فيديوهات من الجهاز | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 459 | إرسال ${selectedMedia.length} عناصر | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 469 | إضافة شرح توضيحي... | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 470 | إضافة شرح توضيحي للوسائط | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 474 | جودة الصور HD | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 477 | عرض الوسائط مرة واحدة | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatMediaPicker.tsx | 482 | تعديل الصورة المحددة | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatPhotoEditor.tsx | 95 | تعذر قراءة الصورة. | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatPhotoEditor.tsx | 107 | تعذر تجهيز الصورة المعدلة. | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatPhotoEditor.tsx | 124 | تعذر تجهيز طبقة الرسم. | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatPhotoEditor.tsx | 132 | تعذر حفظ الصورة المعدلة. | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatPhotoEditor.tsx | 140 | [messages] تعذر تجهيز الصورة المعدلة: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ChatPhotoEditor.tsx | 141 | تعذر حفظ الصورة المعدلة. | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatPhotoEditor.tsx | 186 | تعديل الصورة | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatPhotoEditor.tsx | 198 | ارسم على الصورة | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatPhotoEditor.tsx | 209 | إلغاء التعديل | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatPhotoEditor.tsx | 211 | حفظ التعديلات | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatPhotoEditor.tsx | 217 | أدوات تعديل الصورة | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerMessage.tsx | 16 | ملصق | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 23 | ردود سريعة | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 24 | تعبيرات يومية للمحادثات | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 27 | قلب باليدين | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 27 | تأثر | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 27 | ضحك | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 28 | إعجاب | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 28 | بكاء | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 28 | قلب أبيض | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 29 | إعجاب | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 29 | شكراً | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 29 | لمعان | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 30 | اتفاق | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 30 | دهشة | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 30 | رائع | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 35 | مشاعر مرحة | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 36 | وجوه ومشاعر لكل موقف | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 39 | محبة | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 39 | عناق | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 39 | نعاس | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 40 | تفكير | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 40 | ضحكة محرجة | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 40 | مرح | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 41 | براءة | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 41 | إصرار | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 41 | احتفال | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 42 | لذيذ | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 42 | انبهار | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 42 | راحة | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 47 | لحظات سعيدة | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 48 | تهاني وأجواء احتفالية | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 51 | تهانينا | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 51 | عيد ميلاد | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 51 | احتفال | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 52 | نجمة | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 52 | باقة زهور | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 52 | قلب لامع | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 53 | نخب | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 53 | فوز | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 53 | هدية | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 54 | قوس قزح | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 54 | ديسكو | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 54 | بالون | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 223 | تعذر حفظ حزم الملصقات على هذا الجهاز. | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 230 | تمت إضافة الحزمة إلى الملصقات | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 238 | اختر ملف صورة مدعوماً. | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 246 | قاعدة البيانات غير مهيأة لحفظ الملصقات. | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 252 | ملصق مخصص | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 258 | رُفع الملصق، لكن تعذر حفظه في قائمة هذا الجهاز. | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 265 | تم حفظ الملصق الشفاف | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 285 | الإيموجي والملصقات | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 298 | نوع التعبير | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 307 | إضافة ملصق أو حزمة | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 309 | إضافة إلى الملصقات | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 319 | فئات الإيموجي | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 319 | مجموعات الملصقات | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 322 | المستعملة مؤخراً | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 322 | المستعملة مؤخراً | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 332 | العودة إلى الملصقات | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 332 | العودة | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 335 | ملصقاتي | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 335 | ملصقاتي | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 366 | ملصقاتي المخصصة | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 366 | اختر مجموعة | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 370 | إرسال ${sticker.label} | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 378 | إرسال ${sticker.label} | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 397 | مضافة | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatStickerPanel.tsx | 397 | إضافة إلى التطبيق | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoMessage.tsx | 103 | [messages] تعذر تشغيل فيديو المحادثة: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ChatVideoMessage.tsx | 195 | [messages] تعذر تحميل فيديو المحادثة. | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ChatVideoMessage.tsx | 203 | تشغيل الفيديو | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoMessage.tsx | 207 | معاينة الفيديو | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoMessage.tsx | 218 | إيقاف مؤقت | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoMessage.tsx | 218 | إعادة المحاولة | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoMessage.tsx | 218 | تشغيل | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoMessage.tsx | 234 | موضع الفيديو | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoMessage.tsx | 239 | إلغاء الكتم | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoMessage.tsx | 239 | كتم الصوت | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoMessage.tsx | 243 | ملء الشاشة | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 40 | 'video/mp4', // عام - المتصفح يختار | — | messages | ثابت (JSX) | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 196 | [ChatVideoRecorder] تعذر الوصول للكاميرا: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ChatVideoRecorder.tsx | 198 | تعذر تشغيل الكاميرا. تحقق من الأذونات وحاول مرة أخرى. | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 200 | تم رفض إذن الكاميرا/الميكروفون. يرجى السماح بالوصول من إعدادات المتصفح. | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 202 | لم يتم العثور على كاميرا/ميكروفون على هذا الجهاز. | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 204 | إعدادات الكاميرا المطلوبة غير مدعومة على هذا الجهاز. | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 269 | }, []); // eslint-disable-line react-hooks/exhaustive-deps -- نريد تشغيل الكاميرا مرة واحدة فقط | — | messages | ثابت (JSX) | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 276 | [ChatVideoRecorder] لا يوجد نوع MIME مدعوم صريحاً، سيُستخدم الافتراضي | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ChatVideoRecorder.tsx | 280 | const needsMp4 = true; // المتطلب: فيديوهات المحادثات يجب أن تكون MP4 للتوافق | — | messages | ثابت (JSX) | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 284 | هذا المتصفح/الجهاز لا يدعم تسجيل الفيديو بصيغة MP4/H.264 المطلوبة للتوافق مع جميع الأجهزة. يرجى استخدام متصفح حديث (Chrome، Firefox، Safari  | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 286 | [ChatVideoRecorder] MP4/H.264 غير مدعوم: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ChatVideoRecorder.tsx | 341 | [ChatVideoRecorder] خطأ في التسجيل: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ChatVideoRecorder.tsx | 342 | حدث خطأ أثناء التسجيل. | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 346 | mediaRecorder.start(100); // تجميع البيانات كل 100ms | — | messages | ثابت (JSX) | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 366 | [ChatVideoRecorder] تعذر بدء التسجيل: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ChatVideoRecorder.tsx | 367 | تعذر بدء التسجيل. تحقق من دعم المتصفح. | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 457 | تعذر إرسال الفيديو: المحادثة غير جاهزة. | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 463 | حجم الفيديو يتجاوز 25 ميغابايت. سجل مقطعاً أقصر. | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 469 | مدة الفيديو تتجاوز 60 ثانية. سجل مقطعاً أقصر. | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 499 | skipCompression: true, // رفع مباشر دون ضغط للفيديوهات المسجلة بالكاميرا | — | messages | ثابت (JSX) | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 516 | [ChatVideoRecorder] فشل إدراج الرسالة؛ المعاينة باقية لإعادة المحاولة. | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ChatVideoRecorder.tsx | 525 | [ChatVideoRecorder] تعذر إرسال الفيديو: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ChatVideoRecorder.tsx | 526 | تعذر إرسال الفيديو. حاول مرة أخرى. | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 542 | خطأ الكاميرا | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 547 | إغلاق | — | messages | ثابت (JSX) | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 555 | تسجيل فيديو | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 557 | إغلاق الكاميرا | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 565 | كتم الميكروفون | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 565 | تفعيل الميكروفون | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 575 | تبديل الكاميرا | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 608 | تقدم التسجيل | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 617 | بدء التسجيل | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 629 | استئناف التسجيل | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 629 | إيقاف مؤقت | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 637 | إيقاف التسجيل | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 648 | إعادة التسجيل | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 659 | عرض مرة واحدة | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 667 | إرسال الفيديو | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 691 | معاينة الفيديو | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 693 | إغلاق المعاينة | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 703 | عرض مرة واحدة | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 717 | معاينة الفيديو المسجل | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 729 | إعادة التسجيل | — | messages | ثابت | الملف غير محوَّل |  |
| components/ChatVideoRecorder.tsx | 739 | إرسال الفيديو | — | messages | ثابت | الملف غير محوَّل |  |
| components/CloseFriendsSheet.tsx | 139 | تعذر حفظ قائمة الأصدقاء المقربين | — | common | ثابت | الملف غير محوَّل |  |
| components/CloseFriendsSheet.tsx | 157 | تعذر تحديث بعض الأصدقاء المقربين | — | common | ثابت | الملف غير محوَّل |  |
| components/CloseFriendsSheet.tsx | 163 | تم حفظ قائمة الأصدقاء المقربين | — | common | ثابت | الملف غير محوَّل |  |
| components/CloseFriendsSheet.tsx | 167 | تعذر حفظ قائمة الأصدقاء المقربين | — | common | ثابت | الملف غير محوَّل |  |
| components/CloseFriendsSheet.tsx | 196 | جارٍ الحفظ… | — | common | ثابت | الملف غير محوَّل |  |
| components/CloseFriendsSheet.tsx | 196 | تم | — | common | ثابت | الملف غير محوَّل |  |
| components/CloseFriendsSheet.tsx | 198 | إغلاق | — | common | ثابت | الملف غير محوَّل |  |
| components/CloseFriendsSheet.tsx | 211 | ابحث عن الأصدقاء المتبادلين | — | common | ثابت | الملف غير محوَّل |  |
| components/CommentItem.tsx | 60 | الآن | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentItem.tsx | 64 | الآن | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentItem.tsx | 65 | منذ دقيقة | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentItem.tsx | 66 | منذ دقيقتين | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentItem.tsx | 67 | منذ ${minutes} دقائق | — | comments | ديناميكي (template) | الملف غير محوَّل |  |
| components/CommentItem.tsx | 68 | منذ ${minutes} دقيقة | — | comments | ديناميكي (template) | الملف غير محوَّل |  |
| components/CommentItem.tsx | 71 | منذ ساعة | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentItem.tsx | 72 | منذ ساعتين | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentItem.tsx | 73 | منذ ${hours} ساعات | — | comments | ديناميكي (template) | الملف غير محوَّل |  |
| components/CommentItem.tsx | 74 | منذ ${hours} ساعة | — | comments | ديناميكي (template) | الملف غير محوَّل |  |
| components/CommentItem.tsx | 77 | منذ يوم | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentItem.tsx | 78 | منذ يومين | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentItem.tsx | 79 | منذ ${days} أيام | — | comments | ديناميكي (template) | الملف غير محوَّل |  |
| components/CommentItem.tsx | 80 | منذ ${days} يوم | — | comments | ديناميكي (template) | الملف غير محوَّل |  |
| components/CommentItem.tsx | 83 | منذ شهر | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentItem.tsx | 84 | منذ شهرين | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentItem.tsx | 85 | منذ ${months} أشهر | — | comments | ديناميكي (template) | الملف غير محوَّل |  |
| components/CommentItem.tsx | 86 | منذ ${months} شهر | — | comments | ديناميكي (template) | الملف غير محوَّل |  |
| components/CommentItem.tsx | 90 | عرض ردّ واحد | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentItem.tsx | 91 | عرض ردّين | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentItem.tsx | 92 | عرض ${count} ردود | — | comments | ديناميكي (template) | الملف غير محوَّل |  |
| components/CommentItem.tsx | 93 | عرض ${count} ردًّا | — | comments | ديناميكي (template) | الملف غير محوَّل |  |
| components/CommentItem.tsx | 217 | خيارات التعليق | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentItem.tsx | 262 | إلغاء تثبيت التعليق | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentItem.tsx | 262 | تثبيت التعليق | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentItem.tsx | 299 | إلغاء تقييد الكاتب | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentItem.tsx | 299 | تقييد الكاتب | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentItem.tsx | 337 | تعليق مثبت | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentItem.tsx | 353 | تعديل التعليق | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentItem.tsx | 363 | إلغاء | — | comments | ثابت (JSX) | الملف غير محوَّل |  |
| components/CommentItem.tsx | 371 | جارٍ الحفظ… | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentItem.tsx | 371 | حفظ التعديل | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentItem.tsx | 395 | إعجاب، ${comment.likes_count ?? 0} | — | comments | ديناميكي (template) | الملف غير محوَّل |  |
| components/CommentItem.tsx | 410 | عدم إعجاب، ${comment.dislikes_count ?? 0} | — | comments | ديناميكي (template) | الملف غير محوَّل |  |
| components/CommentItem.tsx | 426 | مرفق التعليق | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentItem.tsx | 437 | الرد${replyCount ?  | — | comments | ديناميكي (template) | الملف غير محوَّل |  |
| components/CommentItem.tsx | 453 | إخفاء الردود | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentItem.tsx | 504 | إغلاق الصورة | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentItem.tsx | 511 | صورة مكبرة | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 93 | حدث خطأ غير معروف | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 98 | التعليقات | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 99 | تعليق واحد | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 100 | تعليقان | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 101 | ${count} تعليقات | — | comments | ديناميكي (template) | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 102 | ${count} تعليقاً | — | comments | ديناميكي (template) | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 289 | تعذر تحميل التعليقات من قاعدة البيانات | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 357 | [comments] تعذر التحقق من صلاحية التعليق: | — | comments | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CommentsDrawer.tsx | 389 | [comments] تعذر تحميل الحسابات المقيدة: | — | comments | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CommentsDrawer.tsx | 404 | [comments] تعذر تحميل الحسابات المقيدة: | — | comments | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CommentsDrawer.tsx | 549 | [comments] Realtime channel ${status} — ستتم إعادة الاشتراك تلقائياً. | — | comments | ديناميكي (template) | الملف غير محوَّل | سجل تقني (console) |
| components/CommentsDrawer.tsx | 733 | تعذر تحديد المنشور الذي تريد التعليق عليه | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 738 | تعذر تحديد حسابك. سجّل الدخول ثم حاول مرة أخرى. | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 743 | لا تملك صلاحية التعليق على هذا المنشور. | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 748 | التعليق طويل جدًا؛ الحد الأقصى 2000 حرف | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 808 | لم يتم الحصول على رابط الصورة بعد رفعها | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 855 | ${displayName(currentUser)} ذكرك في تعليق | — | comments | ديناميكي (template) | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 870 | تعذر حفظ التعليق${error.message ?  | — | comments | ديناميكي (template) | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 895 | تعذر تحديث التفاعل | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 988 | أدخل نصاً صالحاً للتعليق | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1002 | تم تعديل التعليق | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1010 | [comments] تعذر تعديل التعليق: | — | comments | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CommentsDrawer.tsx | 1013 | تعذر حفظ التعديل: طبّق ترحيل إدارة التعليقات (20261201000000_comment_management.sql) على قاعدة البيانات ثم أعد المحاولة. | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1014 | تعذر حفظ التعديل. حاول مرة أخرى. | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1027 | هل تريد حذف هذا التعليق؟ | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1038 | تم حذف التعليق | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1041 | [comments] تعذر حذف التعليق: | — | comments | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CommentsDrawer.tsx | 1044 | تعذر حذف التعليق: طبّق ترحيل إدارة التعليقات (20261201000000_comment_management.sql) على قاعدة البيانات ثم أعد المحاولة. | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1045 | تعذر حذف التعليق. تحقق من صلاحياتك ثم حاول مرة أخرى. | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1058 | لا يوجد محتوى لنسخه | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1063 | تم نسخ التعليق | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1065 | [comments] تعذر نسخ التعليق: | — | comments | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CommentsDrawer.tsx | 1066 | تعذر النسخ؛ تحقق من أذونات الحافظة | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1072 | ما سبب الإبلاغ عن هذا التعليق؟ | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1076 | اكتب سبباً للإبلاغ عن التعليق | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1080 | يجب ألا يتجاوز سبب البلاغ 1000 حرف | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1094 | سبق أن أبلغت عن هذا التعليق | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1098 | تم إرسال البلاغ لمراجعته | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1100 | [comments] تعذر إرسال البلاغ: | — | comments | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CommentsDrawer.tsx | 1101 | تعذر إرسال البلاغ. تحقق من تطبيق تحديث إدارة التعليقات. | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1124 | [comments] تم حفظ الإخفاء محلياً فقط: | — | comments | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CommentsDrawer.tsx | 1130 | تم إخفاء التعليق على هذا الجهاز | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1131 | تم إخفاء التعليق من قائمتك | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1137 | [comments] تم حفظ الإخفاء محلياً فقط: | — | comments | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CommentsDrawer.tsx | 1139 | تم إخفاء التعليق على هذا الجهاز | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1158 | تم إلغاء تثبيت التعليق | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1158 | تم تثبيت التعليق | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1161 | [comments] تعذر تحديث تثبيت التعليق: | — | comments | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CommentsDrawer.tsx | 1162 | تعذر تثبيت التعليق. تحقق من تطبيق تحديث إدارة التعليقات. | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1175 | هل تريد حظر ${name}؟ سيُمنع من التواصل معك. | — | comments | ديناميكي (template) | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1185 | تم حظر الحساب على هذا الجهاز | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1185 | تم حظر الحساب | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1203 | [comments] تعذر حظر الحساب: | — | comments | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CommentsDrawer.tsx | 1204 | تعذر حظر الحساب. حاول مرة أخرى. | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1233 | تم تقييد الحساب | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1233 | تم إلغاء تقييد الحساب | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1235 | تم تقييد الحساب على هذا الجهاز | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1235 | تم إلغاء التقييد على هذا الجهاز | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1241 | [comments] تم حفظ التقييد محلياً فقط: | — | comments | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/CommentsDrawer.tsx | 1243 | تم تقييد الحساب على هذا الجهاز | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1243 | تم إلغاء التقييد على هذا الجهاز | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1305 | التعليقات | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1310 | التعليقات | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1349 | إغلاق التعليقات | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1401 | تعذر التحقق من صلاحية عرض التعليقات. | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1401 | أخفى صاحب المنشور التعليقات عن الآخرين. | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1434 | تعذر التحقق من صلاحية التعليق. | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1434 | التعليق على هذا المنشور متاح لجمهور محدد فقط. | — | comments | ثابت | الملف غير محوَّل |  |
| components/CommentsDrawer.tsx | 1434 | لا يمكن إضافة تعليقات لأن التعليقات مخفية. | — | comments | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 182 | تعذر الاتصال بالحسابات الآن. | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 205 | تعذر تحميل الحسابات. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 218 | تعذر تحميل الحسابات. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 239 | أدخل اسم المكان أو عنوانه. | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 239 | أدخل رابطاً لإضافته. | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 258 | أدخل رابطاً صحيحاً يبدأ بـ https:// أو http://. | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 265 | الموقع غير متاح على هذا الجهاز. أدخل المكان يدوياً. | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 275 | موقعي الحالي | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 280 | تعذر تحديد موقعك. أدخل اسم المكان يدوياً. | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 301 | إغلاق إنشاء المنشور | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 308 | إنشاء منشور | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 326 | إغلاق إنشاء المنشور | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 340 | معاينة الصورة المحددة | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 353 | إزالة الملف | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 367 | صور | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 367 | مقاطع | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 379 | اكتب وصفاً للمنشور... | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 380 | اكتب وصفاً للمنشور | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 386 | {/* اختيار نوع المنشور مع بقاء الصوت المختار مرفقاً */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 388 | نوع المنشور | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 391 | اختيار صورة للمنشور | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 396 | صورة | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 400 | اختيار فيديو للمنشور | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 405 | فيديو | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 408 | نص | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 413 | وجهة النشر | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 415 | وجهة النشر | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 422 | الواجهة الرئيسية | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 430 | الريلز | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 448 | إضافة موقع | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 448 | إضافة رابط | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 448 | الإشارة إلى حساب | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 450 | طي أدوات الوسوم | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 463 | ابحث بالاسم أو اسم المستخدم | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 506 | اسم المكان أو عنوانه | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 506 | example.com أو https://... | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 510 | إضافة | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 523 | جارٍ تحديد الموقع... | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 523 | استخدم موقعي الحالي | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 530 | {/* الخلفية التلقائية المولدة من الصوت: انشرها فوراً أو استبدلها/أزلها */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 544 | تغيير الوسائط | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 553 | إزالة الخلفية | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 560 | {/* الصوت المختار من مكتبة أصوات التطبيق: يظهر مع صاحبه ومعاينته ويمكن إزالته أو تغييره */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 569 | إيقاف معاينة الصوت | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 569 | تشغيل معاينة الصوت | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 578 | تغيير الصوت | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 582 | تغيير | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 587 | إزالة الصوت | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 596 | صاحب الصوت: ${pendingSound.creatorName} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 596 | صوت من المكتبة | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 619 | إضافة موقع | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 620 | الموقع | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 628 | إضافة رابط | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 629 | رابط | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 637 | الإشارة إلى شخص | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 638 | منشن | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 646 | اختيار صوت من مكتبة الأصوات | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 647 | موسيقى | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 662 | جاري النشر… | — | common | ثابت | الملف غير محوَّل |  |
| components/CreatePostModal.tsx | 662 | نشر | — | common | ثابت | الملف غير محوَّل |  |
| components/CustomAllowedCommentersModal.tsx | 118 | إغلاق اختيار المعلقين | — | common | ثابت | الملف غير محوَّل |  |
| components/CustomAllowedCommentersModal.tsx | 132 | إغلاق | — | common | ثابت | الملف غير محوَّل |  |
| components/CustomAllowedCommentersModal.tsx | 145 | ابحث بالاسم أو اسم المستخدم | — | common | ثابت | الملف غير محوَّل |  |
| components/CustomAllowedCommentersModal.tsx | 191 | حفظ الاختيار | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/DefaultAvatar.tsx | 25 | الصورة الافتراضية للملف الشخصي | — | common | ثابت | الملف غير محوَّل |  |
| components/EarnFreeAdButton.tsx | 89 | اكسب مجاناً | — | common | ثابت | الملف غير محوَّل |  |
| components/EditPostSheet.tsx | 50 | تعديل المنشور | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/EditPostSheet.tsx | 56 | إغلاق | — | common | ثابت | الملف غير محوَّل |  |
| components/EditPostSheet.tsx | 69 | ماذا يدور في ذهنك؟ قم بتعديل منشورك هنا... | — | common | ثابت | الملف غير محوَّل |  |
| components/EditPostSheet.tsx | 70 | نص المنشور | — | common | ثابت | الملف غير محوَّل |  |
| components/EditPostSheet.tsx | 76 | الصورة | — | common | ثابت | الملف غير محوَّل |  |
| components/EditPostSheet.tsx | 76 | الفيديو | — | common | ثابت | الملف غير محوَّل |  |
| components/EditPostSheet.tsx | 88 | إلغاء | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/EditPostSheet.tsx | 91 | جارٍ الحفظ... | — | common | ثابت | الملف غير محوَّل |  |
| components/EditPostSheet.tsx | 91 | حفظ التعديلات | — | common | ثابت | الملف غير محوَّل |  |
| components/EmptyState.tsx | 8 | لا يوجد | — | common | ثابت | الملف غير محوَّل |  |
| components/ExpandablePostText.tsx | 79 | عرض أقل | — | common | ثابت | الملف غير محوَّل |  |
| components/ExpandablePostText.tsx | 79 | عرض المزيد | — | common | ثابت | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 273 | try { audio.currentTime = photoSoundTrimRange.start; } catch { /* قد يرفض المتصفح الضبط قبل الجهوزية */ } | — | feed | ثابت (JSX) | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 368 | تعذر نشر التعليق. حاول مرة أخرى. | — | feed | ثابت | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 379 | لا يمكن أن يكون المنشور النصي فارغًا. | — | feed | ثابت | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 390 | اختر صورة بدلًا من الفيديو. | — | feed | ثابت | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 390 | اختر فيديو بدلًا من الصورة. | — | feed | ثابت | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 409 | تعذر تعديل المنشور. حاول مرة أخرى. | — | feed | ثابت | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 427 | تعذر حفظ اختيارك. حاول مرة أخرى. | — | feed | ثابت | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 432 | ما سبب الإبلاغ عن هذا المنشور؟ | — | feed | ثابت | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 442 | سبق أن أبلغت عن هذا المنشور. | — | feed | ثابت | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 442 | تعذر إرسال البلاغ. حاول مرة أخرى. | — | feed | ثابت | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 445 | تم إرسال البلاغ للمراجعة. | — | feed | ثابت | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 450 | هل أنت تأكد من رغبتك في حذف هذا المنشور؟ | — | feed | ثابت | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 456 | تعذر حذف المنشور. حاول مرة أخرى. | — | feed | ثابت | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 465 | تعذر حذف المنشور. حاول مرة أخرى. | — | feed | ثابت | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 472 | خدمة ترويج المنشورات غير متاحة بعد. | — | feed | ثابت | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 507 | عرض ملف ${displayName(post.author)} | — | feed | ديناميكي (template) | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 548 | حالة نشر المنشور | — | feed | ثابت | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 558 | جارٍ رفع الوسائط | — | feed | ثابت | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 558 | جارٍ ضغط الفيديو وتجهيزه | — | feed | ثابت | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 558 | جارٍ حفظ المنشور | — | feed | ثابت | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 558 | تم رفع الفيديو ونشره | — | feed | ثابت | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 558 | تم نشر المنشور | — | feed | ثابت | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 558 | تعذر نشر المنشور | — | feed | ثابت | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 564 | تقدم النشر | — | feed | ثابت | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 574 | حدث خطأ غير متوقع أثناء النشر. | — | feed | ثابت | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 586 | {/* معرض الصور التمريري (Carousel Slider) */} | — | feed | ثابت (JSX) | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 652 | {/* شريط الصوت الموحد: عنصر عادي في التدفق بعد الوسيط ومباشرة قبل التفاعل */} | — | feed | ثابت (JSX) | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 656 | الصوت الأصلي | — | feed | ثابت | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 665 | {/* تشغيل صوت منشور الصور في الخلفية (عنصر مخفي لا يحجز ارتفاعاً) */} | — | feed | ثابت (JSX) | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 702 | {/* وصف منشورات الصور والفيديو ووسومها: بعد الوسيط وشريط الصوت وقبل الخط الفاصل والأزرار */} | — | feed | ثابت (JSX) | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 738 | {/* شريط الأزرار المتجمع جهة اليمين */} | — | feed | ثابت (JSX) | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 741 | {/* 1. الإعجاب */} | — | feed | ثابت (JSX) | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 747 | إلغاء الإعجاب | — | feed | ثابت | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 747 | إعجاب | — | feed | ثابت | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 763 | عرض قائمة الإعجابات | — | feed | ثابت | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 770 | {/* 2. التعليقات */} | — | feed | ثابت (JSX) | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 778 | {/* 3. إعادة النشر: أبيض دائماً، وعلامة صح عند التفعيل */} | — | feed | ثابت (JSX) | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 779 | إلغاء إعادة النشر | — | feed | ثابت | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 779 | إعادة النشر | — | feed | ثابت | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 784 | {/* 4. المشاركة */} | — | feed | ثابت (JSX) | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 785 | مشاركة المنشور | — | feed | ثابت | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 790 | {/* 5. الحفظ: مفرغ افتراضياً ويمتلئ أبيض عند الحفظ */} | — | feed | ثابت (JSX) | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 791 | إزالة من المحفوظات | — | feed | ثابت | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 791 | حفظ المنشور | — | feed | ثابت | الملف غير محوَّل |  |
| components/FeedPostCard.tsx | 825 | إضافة تعليق... | — | feed | ثابت | الملف غير محوَّل |  |
| components/FeedReelViewer.tsx | 201 | استعراض فيديوهات التغذية | — | reels | ثابت | الملف غير محوَّل |  |
| components/FollowButton.tsx | 102 | سبق إرسال طلب المتابعة | — | common | ثابت | الملف غير محوَّل |  |
| components/FollowButton.tsx | 102 | تم إرسال طلب المتابعة | — | common | ثابت | الملف غير محوَّل |  |
| components/FollowButton.tsx | 122 | تعذرت تحديث حالة المتابعة. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| components/FollowButton.tsx | 130 | أتابع | — | common | ثابت | الملف غير محوَّل |  |
| components/FollowButton.tsx | 132 | إلغاء طلب المتابعة | — | common | ثابت | الملف غير محوَّل |  |
| components/FollowButton.tsx | 134 | رد المتابعة | — | common | ثابت | الملف غير محوَّل |  |
| components/FollowButton.tsx | 136 | طلب متابعة | — | common | ثابت | الملف غير محوَّل |  |
| components/FollowButton.tsx | 137 | متابعة | — | common | ثابت | الملف غير محوَّل |  |
| components/FollowButton.tsx | 149 | إلغاء المتابعة | — | common | ثابت | الملف غير محوَّل |  |
| components/FollowButton.tsx | 151 | إلغاء طلب المتابعة | — | common | ثابت | الملف غير محوَّل |  |
| components/FollowButton.tsx | 153 | رد المتابعة | — | common | ثابت | الملف غير محوَّل |  |
| components/FollowButton.tsx | 155 | طلب متابعة | — | common | ثابت | الملف غير محوَّل |  |
| components/FollowButton.tsx | 156 | متابعة | — | common | ثابت | الملف غير محوَّل |  |
| components/FollowListView.tsx | 35 | أتابع | — | common | ثابت | الملف غير محوَّل |  |
| components/FollowListView.tsx | 36 | المتابعون | — | common | ثابت | الملف غير محوَّل |  |
| components/FollowListView.tsx | 236 | رجوع | — | common | ثابت | الملف غير محوَّل |  |
| components/FollowListView.tsx | 243 | قوائم المتابعة | — | common | ثابت | الملف غير محوَّل |  |
| components/FollowRequestsSection.tsx | 35 | أحمد | — | common | ثابت | الملف غير محوَّل |  |
| components/FollowRequestsSection.tsx | 36 | أحمد | — | common | ثابت | الملف غير محوَّل |  |
| components/FollowRequestsSection.tsx | 49 | سارة | — | common | ثابت | الملف غير محوَّل |  |
| components/FollowRequestsSection.tsx | 50 | سارة | — | common | ثابت | الملف غير محوَّل |  |
| components/FollowRequestsSection.tsx | 143 | [notifications] تعذر تحميل عدد طلبات المتابعة الجديدة: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/FollowRequestsSection.tsx | 158 | [notifications] تعذر تحميل طلبات المتابعة: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/FollowRequestsSection.tsx | 159 | تعذر تحميل طلبات المتابعة. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| components/FollowRequestsSection.tsx | 174 | [notifications] تعذر تحميل ملفات أصحاب طلبات المتابعة: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/FollowRequestsSection.tsx | 243 | [notifications] تعذر تحديد طلبات المتابعة كمقروءة: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/FollowRequestsSection.tsx | 244 | تعذر حفظ طلبات المتابعة كمقروءة. | — | common | ثابت | الملف غير محوَّل |  |
| components/FollowRequestsSection.tsx | 275 | [follow requests] تعذر الرد على طلب المتابعة: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/FollowRequestsSection.tsx | 280 | تعذر الرد على طلب المتابعة: دالة القبول غير مثبّتة في قاعدة البيانات. طبّق ملف الترحيل 20270204000000. | — | common | ثابت | الملف غير محوَّل |  |
| components/FollowRequestsSection.tsx | 282 | تعذر قبول طلب المتابعة. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| components/FollowRequestsSection.tsx | 283 | تعذر رفض طلب المتابعة. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| components/FollowRequestsSection.tsx | 320 | فتح طلبات المتابعة${totalUnreadCount ?  | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/FollowRequestsSection.tsx | 350 | العودة إلى الإشعارات | — | common | ثابت | الملف غير محوَّل |  |
| components/FollowRequestsSection.tsx | 360 | إغلاق طلبات المتابعة | — | common | ثابت | الملف غير محوَّل |  |
| components/FollowRequestsSection.tsx | 404 | قبول | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/FollowRequestsSection.tsx | 410 | رفض | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/GlobalErrorDiagnostics.tsx | 206 | وحدة تشخيص الوسائط غير متوفرة في هذه النسخة — لا يؤثر ذلك على التطبيق. | — | errors | ثابت | الملف غير محوَّل |  |
| components/GlobalErrorDiagnostics.tsx | 214 | الخادم حيّ (HTTP ${result.uploadCheck?.status}) — الإصدار: ${version}${result.authCheck ?  | — | errors | ديناميكي (template) | الملف غير محوَّل |  |
| components/GlobalErrorDiagnostics.tsx | 215 | الخادم غير مستجيب (رفع=HTTP ${result.uploadCheck?.status ?? '؟'}، توقيع=HTTP ${result.authCheck?.status ?? '؟'}) — انتظر انتهاء إقلاع الخادم | — | errors | ديناميكي (template) | الملف غير محوَّل |  |
| components/GlobalErrorDiagnostics.tsx | 218 | فشل الفحص الحي. | — | errors | ثابت | الملف غير محوَّل |  |
| components/GlobalErrorDiagnostics.tsx | 239 | لوحة التشخيص | — | errors | ثابت | الملف غير محوَّل |  |
| components/GlobalErrorDiagnostics.tsx | 241 | لوحة التشخيص | — | errors | ثابت (JSX) | الملف غير محوَّل |  |
| components/GlobalErrorDiagnostics.tsx | 255 | إغلاق | — | errors | ثابت | الملف غير محوَّل |  |
| components/GlobalErrorDiagnostics.tsx | 264 | غير معروف — اضغط فحص الخادم الآن | — | errors | ثابت | الملف غير محوَّل |  |
| components/GlobalErrorDiagnostics.tsx | 282 | \nالتفاصيل: ${entry.details} | — | errors | ديناميكي (template) | الملف غير محوَّل |  |
| components/GlobalErrorDiagnostics.tsx | 282 | \nالتلميح: ${entry.hint} | — | errors | ديناميكي (template) | الملف غير محوَّل |  |
| components/GlobalErrorDiagnostics.tsx | 292 | جارٍ الفحص… | — | errors | ثابت | الملف غير محوَّل |  |
| components/GlobalErrorDiagnostics.tsx | 292 | فحص الخادم الآن | — | errors | ثابت | الملف غير محوَّل |  |
| components/GlobalErrorDiagnostics.tsx | 296 | تم النسخ ✓ | — | errors | ثابت | الملف غير محوَّل |  |
| components/GlobalErrorDiagnostics.tsx | 296 | نسخ التقرير الكامل | — | errors | ثابت | الملف غير محوَّل |  |
| components/GlobalErrorDiagnostics.tsx | 306 | تفريغ السجل | — | errors | ثابت (JSX) | الملف غير محوَّل |  |
| components/GlobalErrorToast.tsx | 9 | return /نشر\|حفظ المنشور/.test(operation); | — | errors | ثابت (JSX) | الملف غير محوَّل |  |
| components/GlobalErrorToast.tsx | 47 | {/* التفاصيل التقنية كانت مخفية في الإنتاج (import.meta.env.DEV) فكان | — | errors | ثابت (JSX) | الملف غير محوَّل |  |
| components/GlobalErrorToast.tsx | 48 | تشخيص فشل النشر مستحيلاً على المستخدم. صارت أخطاء النشر تفتح لوحة | — | errors | ثابت (JSX) | الملف غير محوَّل |  |
| components/GlobalErrorToast.tsx | 49 | تفاصيل كاملة مع نسخ في الإنتاج أيضاً؛ وغيرها يبقى كما كان. */} | — | errors | ثابت (JSX) | الملف غير محوَّل |  |
| components/GlobalErrorToast.tsx | 56 | عرض التفاصيل التقنية ونسخها | — | errors | ثابت (JSX) | الملف غير محوَّل |  |
| components/GlobalErrorToast.tsx | 67 | إغلاق التنبيه | — | errors | ثابت | الملف غير محوَّل |  |
| components/GoldCoin.tsx | 24 | عملة ذهبية | — | common | ثابت | الملف غير محوَّل |  |
| components/GoldCoin.tsx | 29 | {/* الحافة الذهبية الداكنة */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/GoldCoin.tsx | 31 | {/* وجه العملة الذهبي */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/GoldCoin.tsx | 33 | {/* الحافة الداخلية */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/GoldCoin.tsx | 35 | {/* اللمعان أعلى اليسار */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/GoldCoin.tsx | 37 | {/* علامة الدولار في المركز */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/HighlightCoverCropper.tsx | 42 | تعديل غلاف أبرز القصص | — | common | ثابت | الملف غير محوَّل |  |
| components/HighlightCoverCropper.tsx | 191 | تعذر تجهيز الصورة. | — | common | ثابت | الملف غير محوَّل |  |
| components/HighlightCoverCropper.tsx | 201 | تعذر تصدير الصورة. | — | common | ثابت | الملف غير محوَّل |  |
| components/HighlightCoverCropper.tsx | 206 | [image cropper] تعذر اقتصاص الصورة: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/HighlightCoverCropper.tsx | 207 | تعذر حفظ الصورة. | — | common | ثابت | الملف غير محوَّل |  |
| components/HighlightCoverCropper.tsx | 234 | تعذر فتح الصورة على هذا الجهاز. اختر صورة JPEG أو PNG — صيغة HEIC قد لا تُفكَّك في هذا المتصفح. | — | common | ثابت | الملف غير محوَّل |  |
| components/HighlightCoverCropper.tsx | 248 | إلغاء الاقتصاص | — | common | ثابت | الملف غير محوَّل |  |
| components/HighlightCoverCropper.tsx | 261 | جارٍ تجهيز الصورة... | — | common | ثابت | الملف غير محوَّل |  |
| components/HighlightCoverCropper.tsx | 261 | تم | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 30 | تعذر تجهيز الصورة. | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 31 | تعذر تجهيز الصورة. | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 51 | تعذر تحميل الصورة للقص. | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 67 | تعذر تجهيز مساحة القص. | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 74 | تعذر حفظ الصورة المقصوصة. | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 272 | تعذر تحميل الحسابات. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 283 | تعذر تحميل الحسابات. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 459 | تعذر تجهيز مساحة القص. | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 465 | تعذر تجهيز الصور. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 501 | أدخل اسم المكان أو عنوانه. | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 512 | الموقع غير متاح على هذا الجهاز. أدخل المكان يدوياً. | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 520 | موقعي الحالي | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 526 | تعذر تحديد موقعك. أدخل اسم المكان يدوياً. | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 533 | إنشاء منشور | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 534 | {/* الهيدر: إلغاء (X) مقابل زر نشر مباشر */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 536 | إلغاء إنشاء المنشور | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 539 | ${activeIndex + 1} من ${images.length} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 539 | إنشاء منشور | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 541 | جارٍ النشر... | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 541 | نشر | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 545 | {/* قسم معاينة الوسائط */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 547 | {/* كبسولة الصوت أعلى المعاينة: [أيقونة الموسيقى + اسم الصوت + X] — ملمومة بحسب طول الاسم، والضغط عليها يفتح مكتبة الأصوات للاستبدال */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 553 | تغيير الصوت من مكتبة الأصوات | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 562 | إزالة الصوت | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 590 | حرّك الصورة داخل إطار القص واضبط التكبير | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 590 | معاينة الصورة بأبعادها الأصلية | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 595 | الصورة ${index + 1} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 618 | ضبط الصورة من الزاوية ${corner} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 636 | التنقل بين الصور | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 641 | عرض الصورة ${index + 1} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 651 | {/* القسم السفلي: الوصف + الوسوم + شريط الأدوات + النوافذ السفلية */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 653 | {/* حقل الوصف: يدعم الهاشتاغات والإشارات كنص حر */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 659 | اكتب وصفاً للمنشور... #هاشتاغ @إشارة | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 660 | اكتب وصفاً للمنشور | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 664 | {/* الوسوم المضافة (موقع/إشارة) */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 673 | {/* الصوت المختار يظهر كبسولة أعلى المعاينة ويُدار من هناك — تشغيله عبر المشغّل الموحّد في الأعلى */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 675 | {/* شريط الأزرار والخدمات */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 677 | مكان ظهور المنشور | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 684 | الواجهة | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 692 | الريلز | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 702 | قص | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 710 | موسيقى | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 719 | إشارة | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 728 | موقع | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 738 | اضغط لتشغيل الصوت | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 742 | {/* نافذة القص السفلية: قوالب الأبعاد + التكبير */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 747 | طي أداة القص | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 751 | قالب القص | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 765 | تصغير الصورة | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 770 | تكبير الصورة داخل إطار القص | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 778 | تكبير الصورة | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 786 | {/* نافذة الإشارة إلى حساب */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 791 | طي أداة الإشارة | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 801 | ابحث بالاسم أو اسم المستخدم | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 835 | {/* نافذة إضافة الموقع */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 840 | طي أداة الموقع | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 852 | اسم المكان أو عنوانه | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 856 | إضافة | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 866 | جارٍ تحديد الموقع... | — | common | ثابت | الملف غير محوَّل |  |
| components/ImagePreviewModal.jsx | 866 | استخدم موقعي الحالي | — | common | ثابت | الملف غير محوَّل |  |
| components/LikesListSheet.tsx | 28 | مستخدم | — | common | ثابت | الملف غير محوَّل |  |
| components/LikesListSheet.tsx | 153 | مستخدم | — | common | ثابت | الملف غير محوَّل |  |
| components/LikesListSheet.tsx | 165 | [likes] تعذر تحميل قائمة الإعجابات: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/LikesListSheet.tsx | 189 | الإعجابات | — | common | ثابت | الملف غير محوَّل |  |
| components/LikesListSheet.tsx | 202 | الإعجابات | — | common | ثابت | الملف غير محوَّل |  |
| components/LikesListSheet.tsx | 242 | إغلاق الإعجابات | — | common | ثابت | الملف غير محوَّل |  |
| components/LikesListSheet.tsx | 266 | الملف الشخصي لـ ${name} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/LikesListSheet.tsx | 291 | اسم المستخدم غير متاح | — | common | ثابت | الملف غير محوَّل |  |
| components/LikesListSheet.tsx | 296 | اسم المستخدم غير متاح | — | common | ثابت | الملف غير محوَّل |  |
| components/MediaDiagnosticAlert.tsx | 172 | تم نسخ التفاصيل ✓ | — | common | ثابت | الملف غير محوَّل |  |
| components/MediaDiagnosticAlert.tsx | 172 | نسخ تفاصيل الخطأ | — | common | ثابت | الملف غير محوَّل |  |
| components/MediaDiagnosticAlert.tsx | 175 | إغلاق | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/MediaPickerModal.jsx | 65 | اختيار الصور | — | common | ثابت | الملف غير محوَّل |  |
| components/MediaPickerModal.jsx | 67 | تأكيد الاختيار | — | common | ثابت | الملف غير محوَّل |  |
| components/MediaPickerModal.jsx | 67 | تأكيد الاختيار | — | common | ثابت | الملف غير محوَّل |  |
| components/MediaPickerModal.jsx | 71 | نوع الوسائط | — | common | ثابت | الملف غير محوَّل |  |
| components/MediaPickerModal.jsx | 79 | المجموعات | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/MediaPickerModal.jsx | 88 | الصور | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/MediaPickerModal.jsx | 92 | إغلاق | — | common | ثابت | الملف غير محوَّل |  |
| components/MediaPickerModal.jsx | 92 | إغلاق | — | common | ثابت | الملف غير محوَّل |  |
| components/MediaPickerModal.jsx | 106 | إلغاء تحديد الصورة | — | common | ثابت | الملف غير محوَّل |  |
| components/MediaPickerModal.jsx | 106 | تحديد الصورة | — | common | ثابت | الملف غير محوَّل |  |
| components/MediaPickerModal.jsx | 109 | صورة من الجهاز | — | common | ثابت | الملف غير محوَّل |  |
| components/MediaPickerModal.jsx | 133 | إضافة صور من الجهاز | — | common | ثابت | الملف غير محوَّل |  |
| components/MediaPickerModal.jsx | 133 | إضافة صور من الجهاز | — | common | ثابت | الملف غير محوَّل |  |
| components/MediaPickerModal.jsx | 137 | إظهار ما تم تحديده ({selectedIds.length}) | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/MediaPickerModal.jsx | 139 | المجموعات | — | common | ثابت | الملف غير محوَّل |  |
| components/MediaPickerModal.jsx | 139 | عرض المجموعات | — | common | ثابت | الملف غير محوَّل |  |
| components/MessageAttachmentSheet.tsx | 149 | قاعدة البيانات غير مهيأة. | — | common | ثابت | الملف غير محوَّل |  |
| components/MessageAttachmentSheet.tsx | 162 | اسم الملف كبير جداً لإرساله. | — | common | ثابت | الملف غير محوَّل |  |
| components/MessageAttachmentSheet.tsx | 172 | تم إرسال المستند | — | common | ثابت | الملف غير محوَّل |  |
| components/MessageAttachmentSheet.tsx | 174 | [messages] تعذر إرسال المستند: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/MessageAttachmentSheet.tsx | 175 | تعذر إرسال المستند. تحقق من الاتصال وحاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| components/MessageAttachmentSheet.tsx | 183 | قاعدة البيانات غير مهيأة. | — | common | ثابت | الملف غير محوَّل |  |
| components/MessageAttachmentSheet.tsx | 204 | تم إرسال الموقع | — | common | ثابت | الملف غير محوَّل |  |
| components/MessageAttachmentSheet.tsx | 206 | [messages] تعذر إرسال الموقع: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/MessageAttachmentSheet.tsx | 207 | تعذر إرسال الموقع. تحقق من الاتصال وحاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| components/MessageAttachmentSheet.tsx | 230 | اختيار مستند لإرساله | — | common | ثابت | الملف غير محوَّل |  |
| components/MessageAttachmentSheet.tsx | 241 | المرفقات | — | common | ثابت | الملف غير محوَّل |  |
| components/MessageAttachmentSheet.tsx | 260 | إغلاق المرفقات | — | common | ثابت | الملف غير محوَّل |  |
| components/MessageAttachmentSheet.tsx | 281 | إرسال الموقع | — | common | ثابت | الملف غير محوَّل |  |
| components/MessageAttachmentSheet.tsx | 283 | العودة إلى المرفقات | — | common | ثابت | الملف غير محوَّل |  |
| components/MessageAttachmentSheet.tsx | 289 | خريطة موقعك الحالي | — | common | ثابت | الملف غير محوَّل |  |
| components/MessageAttachmentSheet.tsx | 309 | }}>إعادة المحاولة | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/MessageAttachmentSheet.tsx | 312 | أضف ملاحظة للموقع… | — | common | ثابت | الملف غير محوَّل |  |
| components/MessagesDiagnosticUI.tsx | 237 | تقرير تشخيص فتح محادثة الرسائل (مؤقت — لا يحتوي على بيانات شخصية) | — | common | ثابت | الملف غير محوَّل |  |
| components/MessagesDiagnosticUI.tsx | 238 | تم الإنشاء: ${new Date().toISOString()} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/MessagesDiagnosticUI.tsx | 239 | عدد المدخلات: ${entries.length} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/MessagesDiagnosticUI.tsx | 244 | بدء | — | common | ثابت | الملف غير محوَّل |  |
| components/MessagesDiagnosticUI.tsx | 245 | انتهاء | — | common | ثابت | الملف غير محوَّل |  |
| components/MessagesDiagnosticUI.tsx | 246 | خطأ | — | common | ثابت | الملف غير محوَّل |  |
| components/MessagesDiagnosticUI.tsx | 249 |  الخطأ: ${entry.error} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/MessagesDiagnosticUI.tsx | 309 | تشخيص فتح المحادثة | — | common | ثابت | الملف غير محوَّل |  |
| components/MessagesDiagnosticUI.tsx | 312 | تشخيص الفتح | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/MessagesDiagnosticUI.tsx | 326 | إغلاق | — | common | ثابت | الملف غير محوَّل |  |
| components/MessagesDiagnosticUI.tsx | 348 | بدء | — | common | ثابت | الملف غير محوَّل |  |
| components/MessagesDiagnosticUI.tsx | 348 | انتهاء | — | common | ثابت | الملف غير محوَّل |  |
| components/MessagesDiagnosticUI.tsx | 348 | خطأ | — | common | ثابت | الملف غير محوَّل |  |
| components/MessagesDiagnosticUI.tsx | 354 | الخطأ: {entry.error} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/MessagesDiagnosticUI.tsx | 370 | تم النسخ ✓ | — | common | ثابت | الملف غير محوَّل |  |
| components/MessagesDiagnosticUI.tsx | 372 | تعذر النسخ | — | common | ثابت | الملف غير محوَّل |  |
| components/MessagesDiagnosticUI.tsx | 373 | نسخ تقرير التشخيص | — | common | ثابت | الملف غير محوَّل |  |
| components/MessagesDiagnosticUI.tsx | 377 | مسح السجل | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/MessagesDiagnosticUI.tsx | 382 | هذا السجل مؤقت وآمن: لا يُسجل محتوى الرسائل ولا أسماء المستخدمين ولا معرفات الحسابات ولا رموز المصادقة. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/MessagesDiagnosticUI.tsx | 383 | يُعرض فقط عند تفعيل معامل الرابط `?aaniDiagnostic` ولا يُرسل أي شيء للخادم. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/NearbyUsersSheet.tsx | 278 | إعدادات الاتصال بقاعدة البيانات غير مكتملة. | — | common | ثابت | الملف غير محوَّل |  |
| components/NearbyUsersSheet.tsx | 298 | [nearby] تعذر تحديث القائمة: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/NearbyUsersSheet.tsx | 305 | تعذر تحميل الأشخاص القريبين. تحقق من الاتصال ثم أعد المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| components/NearbyUsersSheet.tsx | 397 | [nearby] تعذر تحديد الموقع: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/NearbyUsersSheet.tsx | 546 | تعذر تحميل الأقضية. تحقق من الاتصال. | — | common | ثابت | الملف غير محوَّل |  |
| components/NearbyUsersSheet.tsx | 551 | تعذر تحميل المحافظات. تحقق من الاتصال. | — | common | ثابت | الملف غير محوَّل |  |
| components/NearbyUsersSheet.tsx | 653 | تعذر تحديد محافظتك من الموقع الجديد. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| components/NearbyUsersSheet.tsx | 671 | [nearby] تعذر إعادة تعيين الموقع: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/NearbyUsersSheet.tsx | 689 | تعذر تغيير الظهور قبل تحميل ملفك. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| components/NearbyUsersSheet.tsx | 693 | إعدادات الاتصال بقاعدة البيانات غير مكتملة. | — | common | ثابت | الملف غير محوَّل |  |
| components/NearbyUsersSheet.tsx | 706 | تعذر تشغيل الظهور. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| components/NearbyUsersSheet.tsx | 706 | تعذر إيقاف الظهور. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| components/NearbyUsersSheet.tsx | 711 | أصبح ملفك ظاهراً لمن حولك. | — | common | ثابت | الملف غير محوَّل |  |
| components/NearbyUsersSheet.tsx | 711 | تم إخفاء ملفك من قائمة الأشخاص القريبين. | — | common | ثابت | الملف غير محوَّل |  |
| components/NearbyUsersSheet.tsx | 745 | الأشخاص القريبون | — | common | ثابت | الملف غير محوَّل |  |
| components/NearbyUsersSheet.tsx | 748 | رجوع | — | common | ثابت | الملف غير محوَّل |  |
| components/NearbyUsersSheet.tsx | 760 | الظهور في قائمة الأشخاص القريبين | — | common | ثابت | الملف غير محوَّل |  |
| components/NearbyUsersSheet.tsx | 762 | {/* اسم الموقع يفتح واجهة الاختيار: المحافظة هي الموقع العام. */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/NearbyUsersSheet.tsx | 767 | لم تُحدد منطقتك | — | common | ثابت | الملف غير محوَّل |  |
| components/NearbyUsersSheet.tsx | 768 | اختيار الموقع${area ?  | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/NearbyUsersSheet.tsx | 775 | لم تُحدد منطقتك | — | common | ثابت | الملف غير محوَّل |  |
| components/NearbyUsersSheet.tsx | 780 | فلترة المنطقة | — | common | ثابت | الملف غير محوَّل |  |
| components/NearbyUsersSheet.tsx | 785 | المستوى الإداري الأعلى | — | common | ثابت | الملف غير محوَّل |  |
| components/NearbyUsersSheet.tsx | 812 | إعادة المحاولة | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/NearbyUsersSheet.tsx | 830 | {/* بلا منطقة موثوقة لا ندّعي نتيجة فارغة في «كل العراق». */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/NearbyUsersSheet.tsx | 833 | لا يوجد أشخاص في هذه المنطقة حالياً. | — | common | ثابت | الملف غير محوَّل |  |
| components/NearbyUsersSheet.tsx | 834 | لم نتمكن من تحديد منطقتك. اضغط اسم المنطقة بجانب «الظهور» لاختيارها. | — | common | ثابت | الملف غير محوَّل |  |
| components/NearbyUsersSheet.tsx | 838 | عرض المستوى الأعلى | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/NearbyUsersSheet.tsx | 874 | {/* ---------- واجهة اختيار الموقع ---------- */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/NearbyUsersSheet.tsx | 880 | اختيار الموقع | — | common | ثابت | الملف غير محوَّل |  |
| components/NearbyUsersSheet.tsx | 885 | إغلاق | — | common | ثابت | الملف غير محوَّل |  |
| components/NearbyUsersSheet.tsx | 889 | قائمة المحافظات | — | common | ثابت | الملف غير محوَّل |  |
| components/NearbyUsersSheet.tsx | 904 | العراق | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/NearbyUsersSheet.tsx | 922 | ابحث في ${pickerHeading}... | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/NearbyUsersSheet.tsx | 923 | بحث في ${pickerHeading} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/NearbyUsersSheet.tsx | 970 | جارٍ تحديد الموقع… | — | common | ثابت | الملف غير محوَّل |  |
| components/NearbyUsersSheet.tsx | 970 | إعادة تعيين الموقع | — | common | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 188 | الكل | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 189 | الإعجابات | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 190 | التعليقات | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 191 | المتابعات | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 192 | الاقتراحات | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 213 | return ['like', 'reply', 'mention'].includes(item.type) && /ستوري\|قصة\|قصتك/i.test(item.content \|\| ''); | — | notifications | ثابت (JSX) | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 220 | مكالمة صوتية | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 220 | أرسل لك رسالة | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 233 | ردّ على أبرز قصصك | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 236 | قصتك | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 237 | تعليقك | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 237 | منشورك | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 238 | و ${Intl.NumberFormat('ar-IQ').format(aggregateCount - 1)} آخرين أعجبوا بـ${target} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 242 | أعجب بقصتك | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 243 | ردّ على قصتك | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 244 | تفاعل مع قصتك | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 246 | أعجب بتعليقك | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 246 | أعجب بمنشورك | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 249 | أعاد نشر منشورك أو ريلز | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 250 | علّق على منشورك | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 251 | ردّ على تعليقك | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 252 | بدأ بمتابعتك | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 253 | أشار إليك في تعليق | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 254 | أرسل لك رسالة | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 255 | أرسل لك رسالة | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 256 | اتصل بك | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 257 | اتصل بك | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 259 | أرسل لك إشعاراً جديداً | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 373 | إشعار | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 378 | قصة | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 383 | إعجاب | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 387 | تعليق | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 391 | إعادة نشر | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 395 | رسالة | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 399 | مكالمة | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 603 | إعدادات Supabase غير مكتملة. | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 740 | [notifications] تعذر إثراء الإشعارات: | — | notifications | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/NotificationsModal.tsx | 763 | تعذر تحميل الإشعارات. | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 785 | [notifications] تعذر حذف الإشعارات القديمة: | — | notifications | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/NotificationsModal.tsx | 787 | [notifications] تعذر حذف الإشعارات القديمة: | — | notifications | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/NotificationsModal.tsx | 875 | return; // فشل صامت: النقاط تبقى حتى إغلاق الشاشة | — | notifications | ثابت (JSX) | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 891 | إعدادات Supabase غير مكتملة. | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 929 | تعذر تحميل الاقتراحات. | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 1017 | if (stateRestore) return; // overlayBack يتولى الإطلاق من حالة المدخل. | — | notifications | ثابت (JSX) | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 1107 | if (stateRestore) return; // overlayBack يتولى الإطلاق من حالة المدخل. | — | notifications | ثابت (JSX) | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 1287 | تعذر حفظ حالة الإشعار كمقروء. حاول مرة أخرى. | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 1492 | الانتقال إلى ملف ${actorName} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 1540 | إجمالي ${item.aggregateCount} تفاعلات | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 1566 | إغلاق الإشعارات | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 1582 | تصفية الإشعارات | — | notifications | ثابت | الملف غير محوَّل |  |
| components/NotificationsModal.tsx | 1633 | إعادة المحاولة | — | notifications | ثابت (JSX) | الملف غير محوَّل |  |
| components/PasswordRecoverySheet.tsx | 52 | إعدادات الاتصال بقاعدة البيانات غير مكتملة. | — | auth | ثابت | الملف غير محوَّل |  |
| components/PasswordRecoverySheet.tsx | 56 | اختر كلمة مرور من ${MIN_PASSWORD_LENGTH} أحرف على الأقل. | — | auth | ديناميكي (template) | الملف غير محوَّل |  |
| components/PasswordRecoverySheet.tsx | 60 | كلمتا المرور غير متطابقتين. | — | auth | ثابت | الملف غير محوَّل |  |
| components/PasswordRecoverySheet.tsx | 72 | تم تعيين كلمة المرور. جلستك ما زالت قائمة. | — | auth | ثابت | الملف غير محوَّل |  |
| components/PasswordRecoverySheet.tsx | 74 | تعذر تعيين كلمة المرور. اطلب رابط تحقق جديداً ثم حاول مجدداً. | — | auth | ثابت | الملف غير محوَّل |  |
| components/PasswordRecoverySheet.tsx | 92 | تحققنا من ملكية بريد الحساب عبر الرابط. اختر كلمة مرور جديدة — جلستك على هذا الجهاز تبقى مفتوحة. | — | auth | ثابت (JSX) | الملف غير محوَّل |  |
| components/PasswordRecoverySheet.tsx | 96 | كلمة المرور الجديدة | — | auth | ثابت (JSX) | الملف غير محوَّل |  |
| components/PasswordRecoverySheet.tsx | 109 | تأكيد كلمة المرور الجديدة | — | auth | ثابت (JSX) | الملف غير محوَّل |  |
| components/PasswordRecoverySheet.tsx | 127 | إلغاء | — | auth | ثابت (JSX) | الملف غير محوَّل |  |
| components/PasswordRecoverySheet.tsx | 134 | جارٍ الحفظ... | — | auth | ثابت | الملف غير محوَّل |  |
| components/PasswordRecoverySheet.tsx | 134 | حفظ كلمة المرور | — | auth | ثابت | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 152 | تعذّر حفظ الإعداد | — | common | ثابت | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 319 | [popularity sheet] تعذر تحديث البيانات: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/PopularityGiftsSheet.tsx | 402 | [popularity sheet] تعذر استعادة سجل الهدايا: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/PopularityGiftsSheet.tsx | 418 | [popularity sheet] تعذر جلب كتالوج الهدايا: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/PopularityGiftsSheet.tsx | 433 | [popularity sheet] تعذر تحميل صفحة إضافية: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/PopularityGiftsSheet.tsx | 451 | خدمة شحن الرصيد غير متاحة حالياً. | — | common | ثابت | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 474 | لا يمكن تغيير الهدية أو المستلم قبل حسم العملية المعلقة. | — | common | ثابت | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 491 | تعذّر تأكيد الإرسال. أعد المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 495 | فشل إرسال الهدية. | — | common | ثابت | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 506 | تم استلام الطلب (مكرر، لم يُخصم رصيد إضافي). | — | common | ثابت | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 507 | تم إرسال الهدية بنجاح. | — | common | ثابت | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 512 | [popularity sheet] تعذر الإرسال: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/PopularityGiftsSheet.tsx | 514 | تعذّر الإرسال. أعد المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 563 | وسم الشعبية | — | common | ثابت | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 575 | {/* طبقة خلفية معتمة عند فتح النافذة */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 594 | {/* مقبض السحب في المنتصف */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 622 | {/* رأس النافذة: زر إغلاق في أقصى اليسار وعنوان مركزي */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 628 | إغلاق وسم الشعبية | — | common | ثابت | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 635 | {/* إعلان Native Banner داخل النافذة أسفل العنوان: مساحة محجوزة بحجمه، | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 636 | ولا يغطي شبكة الهدايا ولا زر الإرسال. */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 639 | {/* المحتوى: مسافة رأسية مرنة حسب ارتفاع الشاشة، وكل العناصر الرئيسية | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 640 | تظهر عند الفتح على الهواتف المستهدفة بلا تمرير. */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 642 | {/* ===== بطاقة وسم الشعبية ===== */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 646 | إجمالي وسم الشعبية | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 654 | فتح سجل وسم الشعبية | — | common | ثابت | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 656 | السجل | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 666 | {totalReceived} هدية مستلمة | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 675 | {/* ===== الرصيد والشحن: رصيد + زرا شحن/اكسب مجاناً موحّدان ===== */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 680 | رصيد العملات | — | common | ثابت | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 684 | جارٍ قراءة الرصيد من الخادم | — | common | ثابت | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 696 | خدمة الشحن غير متاحة | — | common | ثابت | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 703 | {/* زر الربح المجاني: نفس مكوّن الإعدادات (إعلان مكافأة + SSV). */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 714 | الهدايا مجانية بصلاحية الإدارة | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 720 | {/* ===== شبكة الهدايا (مخفية عن المالك لمنع إهداء النفس) ===== */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 724 | اختر هدية لإرسالها (الهدايا غير المتاحة لرصيدك لا يمكن اختيارها) | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 770 | مجانية | — | common | ثابت | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 780 | {/* ملخص الهدية المختارة: خارج منطقة التمرير، ظاهر دائماً فوق زر الإرسال */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 784 | {/* ===== زر إرسال الهدية: ثابت داخل النافذة، ظاهر فور الفتح بلا تمرير (مخفى عن المالك) ===== */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 787 | {/* ملخص الهدية المختارة: خارج منطقة التمرير — الاسم والسعر بالعملة | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 788 | الذهبية ونقاط الشعبية ظاهرة دائماً فوق زر الإرسال. */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 796 | {selectedGift.popularity_points} نقطة شعبية للمستلم | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 800 | مجانية | — | common | ثابت | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 812 | اختر هدية للإرسال | — | common | ثابت | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 836 | جارٍ الإرسال… | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 839 | إعادة المحاولة | — | common | ثابت | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 842 | إرسال هدية (مجاني) | — | common | ثابت | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 850 | {/* ===== الهدية المميزة: طبقة عرض مستقلة في منتصف النافذة ===== */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 896 | سجل وسم الشعبية | — | common | ثابت | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 957 | إغلاق سجل وسم الشعبية | — | common | ثابت | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 969 | جارٍ الحفظ… | — | common | ثابت | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 969 | إظهار السجل | — | common | ثابت | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 969 | إخفاء السجل | — | common | ثابت | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 976 | سجل وسم الشعبية | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 987 | سجل الهدايا المستلمة خاص لهذا الحساب. | — | common | ثابت | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 988 | لا توجد هدايا مستلمة في سجل وسم الشعبية بعد. | — | common | ثابت | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 1041 | فتح ملف ${sender ? displayName(sender) : 'مُرسل'} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 1045 | مُرسل | — | common | ثابت | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 1052 | مُرسل | — | common | ثابت | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 1057 | ${getGiftDisplayName(gift.name)} · ${gift.popularity_points} نقطة شعبية | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 1057 | هدية | — | common | ثابت | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 1063 | {/* الهدية مباشرة على خلفية السجل: بلا مربع أو بطاقة أو دائرة | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 1064 | أو خلفية أو إطار. GiftVisual يحدد الرسم/الصورة/الرمز. */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 1085 | جارٍ التحميل… | — | common | ثابت | الملف غير محوَّل |  |
| components/PopularityGiftsSheet.tsx | 1085 | تحميل المزيد | — | common | ثابت | الملف غير محوَّل |  |
| components/PostAudioBadge.tsx | 31 | الصوت الأصلي | — | common | ثابت | الملف غير محوَّل |  |
| components/PostAudioBadge.tsx | 62 | شريط الصوت | — | common | ثابت | الملف غير محوَّل |  |
| components/PostAudioBadge.tsx | 83 | استخدام الصوت ${label} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/PostAudioBadge.tsx | 87 | ♪ استخدام | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PostCard.tsx | 80 | {/* رأس المنشور */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PostCard.tsx | 99 | {/* مرفقات الوسائط */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PostCard.tsx | 118 | صورة المنشور ${index + 1} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/PostCard.tsx | 127 | {/* شريط الصوت الموحد بعد الوسيط مباشرة */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PostCard.tsx | 130 | الصوت الأصلي - ${displayName(post.author) \|\| 'المستخدم'} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/PostCard.tsx | 140 | {/* شريط الأزرار */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PostCard.tsx | 153 | إلغاء الإعجاب | — | common | ثابت | الملف غير محوَّل |  |
| components/PostCard.tsx | 153 | إعجاب | — | common | ثابت | الملف غير محوَّل |  |
| components/PostCard.tsx | 169 | عرض قائمة الإعجابات | — | common | ثابت | الملف غير محوَّل |  |
| components/PostHeaderIdentity.tsx | 51 | ${publisherName} و ${primaryName} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/PostHeaderIdentity.tsx | 56 | عرض جميع الأشخاص المشار إليهم | — | common | ثابت | الملف غير محوَّل |  |
| components/PostHeaderIdentity.tsx | 141 | الأشخاص المشار إليهم في المنشور | — | common | ثابت | الملف غير محوَّل |  |
| components/PostHeaderIdentity.tsx | 151 | إغلاق | — | common | ثابت | الملف غير محوَّل |  |
| components/PostImagePreview.tsx | 8 | تعذّر تحميل الصورة | — | common | ثابت | الملف غير محوَّل |  |
| components/PostImagePreview.tsx | 10 | جارٍ تحميل الصورة | — | common | ثابت | الملف غير محوَّل |  |
| components/PostImagePreview.tsx | 12 | اضغط لإعادة المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| components/PostImagePreview.tsx | 198 | معاينة الصورة | — | common | ثابت | الملف غير محوَّل |  |
| components/PostImagePreview.tsx | 208 | إغلاق معاينة الصورة | — | common | ثابت | الملف غير محوَّل |  |
| components/PostMetadataChips.tsx | 70 | إزالة ${tag.kind === 'location' ? 'الموقع' : tag.kind === 'link' ? 'الرابط' : 'الإشارة'} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/PostOptionsSheet.tsx | 78 | خيارات المنشور | — | common | ثابت | الملف غير محوَّل |  |
| components/PostOptionsSheet.tsx | 184 | إلغاء مهتم | — | common | ثابت | الملف غير محوَّل |  |
| components/PostOptionsSheet.tsx | 184 | مهتم | — | common | ثابت | الملف غير محوَّل |  |
| components/PostOptionsSheet.tsx | 195 | إلغاء غير مهتم | — | common | ثابت | الملف غير محوَّل |  |
| components/PostOptionsSheet.tsx | 195 | غير مهتم | — | common | ثابت | الملف غير محوَّل |  |
| components/PostOptionsSheet.tsx | 208 | حذف* | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PostPrivacySheet.tsx | 84 | قاعدة البيانات غير مهيأة. | — | common | ثابت | الملف غير محوَّل |  |
| components/PostPrivacySheet.tsx | 110 | تعذر حفظ الخصوصية. تأكد من تطبيق ترحيل خصوصية المنشورات في Supabase. | — | common | ثابت | الملف غير محوَّل |  |
| components/PostPrivacySheet.tsx | 115 | تم حفظ إعدادات الخصوصية | — | common | ثابت | الملف غير محوَّل |  |
| components/PostPrivacySheet.tsx | 144 | إغلاق تعديل الخصوصية | — | common | ثابت | الملف غير محوَّل |  |
| components/PostPrivacySheet.tsx | 154 | إخفاء الإعجابات | — | common | ثابت | الملف غير محوَّل |  |
| components/PostPrivacySheet.tsx | 160 | إخفاء التعليقات | — | common | ثابت | الملف غير محوَّل |  |
| components/PostPrivacySheet.tsx | 165 | من يمكنه التعليق؟ | — | common | ثابت | الملف غير محوَّل |  |
| components/PostPrivacySheet.tsx | 167 | الجميع | — | common | ثابت | الملف غير محوَّل |  |
| components/PostPrivacySheet.tsx | 168 | المتابعون | — | common | ثابت | الملف غير محوَّل |  |
| components/PostPrivacySheet.tsx | 169 | أشخاص محددون | — | common | ثابت | الملف غير محوَّل |  |
| components/PostPrivacySheet.tsx | 196 | إلغاء | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PostPrivacySheet.tsx | 199 | جارٍ الحفظ… | — | common | ثابت | الملف غير محوَّل |  |
| components/PostPrivacySheet.tsx | 199 | حفظ الإعدادات | — | common | ثابت | الملف غير محوَّل |  |
| components/PostVideoPreview.tsx | 409 | الفيديو وعناصر التحكم | — | common | ثابت | الملف غير محوَّل |  |
| components/PostVideoPreview.tsx | 544 | تشغيل الصوت | — | common | ثابت | الملف غير محوَّل |  |
| components/PostVideoPreview.tsx | 544 | كتم الصوت | — | common | ثابت | الملف غير محوَّل |  |
| components/PostVideoPreview.tsx | 559 | شريط تقدم الفيديو | — | common | ثابت | الملف غير محوَّل |  |
| components/PostVideoPreview.tsx | 574 | تقدم الفيديو | — | common | ثابت | الملف غير محوَّل |  |
| components/ProfileFeedViewer.tsx | 68 | تغذية منشورات الملف الشخصي | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileFeedViewer.tsx | 74 | إغلاق عرض المنشورات | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 133 | معاينة القصة | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 138 | قصة نصية | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 383 | اتصال قاعدة البيانات غير متاح. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 402 | تعذر تحميل أرشيف القصص. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 466 | اختر صورة أو مقطع فيديو صالحاً. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 514 | اتصال قاعدة البيانات غير متاح. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 541 | أبرز القصص | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 553 | لم تُرجع قاعدة البيانات القصة المحفوظة. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 557 | أُضيفت القصة إلى ${targetCollection.title}. | — | profile | ديناميكي (template) | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 557 | أُنشئت المجموعة وأُضيفت إليها القصة. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 567 | [profile highlights] تعذر حذف الوسيط غير المحفوظ: | — | profile | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ProfileHighlightsManager.tsx | 569 | [profile highlights] تعذر حفظ أبرز القصص: | — | profile | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ProfileHighlightsManager.tsx | 571 | هذه القصة موجودة بالفعل في أبرز القصص. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 572 | تعذر حفظ القصة في أبرز القصص. حاول مرة أخرى. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 583 | اتصال قاعدة البيانات غير متاح. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 587 | هذه القصة موجودة بالفعل في أبرز القصص. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 595 | أبرز القصص | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 607 | لم تُرجع قاعدة البيانات القصة المحفوظة. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 610 | أُضيفت القصة إلى ${targetCollection.title}. | — | profile | ديناميكي (template) | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 610 | أُنشئت المجموعة وأُضيفت إليها القصة. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 616 | [profile highlights] تعذر حفظ قصة الأرشيف: | — | profile | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ProfileHighlightsManager.tsx | 618 | هذه القصة موجودة بالفعل في أبرز القصص. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 619 | تعذر حفظ القصة في أبرز القصص. حاول مرة أخرى. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 634 | إنشاء أبرز القصص | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 637 | مصدر أبرز القصص | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 639 | الأرشيف | — | profile | ثابت (JSX) | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 642 | الاستوديو | — | profile | ثابت (JSX) | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 659 | أضف وصفاً اختيارياً... | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 681 | معاينة القصة ${story.caption?.trim() \|\| 'المحفوظة'} | — | profile | ديناميكي (template) | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 683 | مضافة | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 683 | قصة محفوظة | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 705 | معاينة الوسيط المختار | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 707 | إزالة الوسيط المختار | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 721 | اكتب وصفاً قصيراً... | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 724 | اختيار صورة أو فيديو لإضافته إلى أبرز القصص | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 745 | العودة لاختيار القصة | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 754 | اكتب عنواناً يظهر أسفل الدائرة | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 767 | إضافة إلى مجموعة ${collection.title} | — | profile | ديناميكي (template) | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 783 | معاينة القصة | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 816 | قصة محفوظة | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 822 | قصة نصية | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 834 | محمد | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 839 | محمد | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 848 | قصة محفوظة | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 852 | إغلاق الستوري | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 861 | مضافة بالفعل إلى أبرز القصص | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 861 | إضافة إلى أبرز القصص | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 876 | اختيار مجموعة لأبرز القصص | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 883 | إغلاق اختيار المجموعة | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 893 | إضافة القصة إلى مجموعة ${collection.title} | — | profile | ديناميكي (template) | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 918 | العنوان | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1172 | اختر ملف صورة صالحاً. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1182 | اكتب عنواناً للمجموعة أولاً. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1186 | اتصال قاعدة البيانات غير متاح. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1216 | تم تحديث المجموعة. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1220 | [profile highlights] تعذر حذف الغلاف القديم: | — | profile | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ProfileHighlightsManager.tsx | 1222 | [profile highlights] تعذر حذف الغلاف القديم: | — | profile | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ProfileHighlightsManager.tsx | 1229 | [profile highlights] تعذر حذف الغلاف غير المحفوظ: | — | profile | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ProfileHighlightsManager.tsx | 1231 | [profile highlights] تعذر حذف الغلاف غير المحفوظ: | — | profile | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ProfileHighlightsManager.tsx | 1234 | [profile highlights] تعذر تحديث المجموعة: | — | profile | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ProfileHighlightsManager.tsx | 1235 | تعذر حفظ تغييرات المجموعة. حاول مرة أخرى. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1244 | اتصال قاعدة البيانات غير متاح. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1260 | تم حذف مجموعة أبرز القصص. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1263 | [profile highlights] تعذر حذف غلاف المجموعة: | — | profile | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ProfileHighlightsManager.tsx | 1264 | [profile highlights] تعذر حذف غلاف المجموعة: | — | profile | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ProfileHighlightsManager.tsx | 1267 | [profile highlights] تعذر حذف المجموعة: | — | profile | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ProfileHighlightsManager.tsx | 1268 | تعذر حذف المجموعة. حاول مرة أخرى. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1277 | اتصال قاعدة البيانات غير متاح. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1294 | تم حذف القصة والمجموعة لأنها كانت تحتوي على القصة فقط. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1297 | [profile highlights] تعذر حذف غلاف المجموعة: | — | profile | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ProfileHighlightsManager.tsx | 1298 | [profile highlights] تعذر حذف غلاف المجموعة: | — | profile | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ProfileHighlightsManager.tsx | 1307 | تم حذف القصة من المجموعة. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1309 | [profile highlights] تعذر حذف القصة: | — | profile | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ProfileHighlightsManager.tsx | 1310 | تعذر حذف القصة. حاول مرة أخرى. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1376 | [profile highlights] تعذر تحميل مدد القصص الأصلية: | — | profile | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ProfileHighlightsManager.tsx | 1386 | [profile highlights] تعذر تحميل مدد القصص الأصلية: | — | profile | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ProfileHighlightsManager.tsx | 1502 | [profile highlights] تعذر تحميل حالة الإعجاب: | — | profile | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ProfileHighlightsManager.tsx | 1507 | [profile highlights] تعذر تحميل حالة الإعجاب: | — | profile | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ProfileHighlightsManager.tsx | 1534 | أعجب بأبرز قصصك | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1537 | [profile highlights] تعذر إرسال إشعار الإعجاب: | — | profile | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ProfileHighlightsManager.tsx | 1540 | [profile highlights] تعذر حفظ الإعجاب: | — | profile | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ProfileHighlightsManager.tsx | 1541 | تعذر حفظ الإعجاب. حاول مرة أخرى. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1569 | لم نتأكد من إرسال الرد. تحقق من المحادثة قبل إعادة المحاولة. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1576 | تم إرسال الرد، لكن تعذر حفظ معاينة الستوري معه. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1578 | تم إرسال الرد في الرسائل الخاصة | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1581 | [profile highlights] تعذر إرسال الرد في الرسائل الخاصة: | — | profile | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ProfileHighlightsManager.tsx | 1582 | تعذر إرسال الرد. تحقق من الاتصال وحاول مرة أخرى. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1595 | أبرز القصص: ${activeCollection.title} | — | profile | ديناميكي (template) | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1737 | قصة نصية | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1750 | محمد | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1755 | محمد | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1763 | قصة محفوظة | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1768 | خيارات المجموعة | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1772 | إغلاق أبرز القصص | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1780 | القصة التالية | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1781 | القصة السابقة | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1791 | رد على أبرز القصص... | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1791 | سجّل الدخول لإرسال رد | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1792 | اكتب رداً على أبرز القصص | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1808 | إرسال الرد | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1813 | إلغاء الإعجاب بأبرز القصص | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1813 | الإعجاب بأبرز القصص | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1826 | خيارات إدارة أبرز القصص | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1849 | جارٍ الحفظ... | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1849 | حفظ | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1854 | اختيار صورة غلاف للمجموعة | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1857 | معاينة غلاف المجموعة | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1859 | غلاف المجموعة الحالي | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1867 | اختيار صورة غلاف للمجموعة | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1871 | اكتب عنوان المجموعة | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1891 | اختيار ما تريد حذفه | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1914 | حذف القصة؟ | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1914 | حذف المجموعة؟ | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1918 | سيتم حذف القصة الحالية. لأنها آخر قصة، ستُحذف مجموعة «${activeCollection.title}» الفارغة أيضاً. | — | profile | ديناميكي (template) | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1919 | سيتم حذف القصة الحالية فقط من مجموعة «${activeCollection.title}»، وستبقى بقية القصص. | — | profile | ديناميكي (template) | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1920 | سيتم حذف مجموعة «${activeCollection.title}» وجميع قصصها نهائياً من ملفك الشخصي. | — | profile | ديناميكي (template) | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1924 | جارٍ الحذف... | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1924 | حذف القصة | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileHighlightsManager.tsx | 1924 | حذف المجموعة | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileReelsPlayer.tsx | 117 | [reels] عمود مفقود في posts — أُعيد استعلام ريلز الملف بدونه | — | profile | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ProfileReelsPlayer.tsx | 128 | [reels] فشل استعلام ريلز الملف — إعادة المحاولة بكل الأعمدة (*) | — | profile | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ProfileReelsPlayer.tsx | 133 | [reels] فشل جلب ريلز الملف الشخصي | — | profile | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ProfileReelsPlayer.tsx | 199 | مشغل ريلز الملف الشخصي | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileReelsPlayer.tsx | 222 | إغلاق | — | profile | ثابت (JSX) | الملف غير محوَّل |  |
| components/ProfileRoseBadge.tsx | 232 | وسام الوردة | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileRoseBadge.tsx | 245 | وسام الوردة | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileRoseBadge.tsx | 246 | اضغط مطوّلاً لتعديل موضع الوردة | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileRoseBadge.tsx | 702 | وسام الوردة | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileRoseBadge.tsx | 705 | اضغط مطوّلاً للتعديل، ثم اسحب أو كبّر بإصبعين أو دوّر من المقبض | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileRoseBadge.tsx | 722 | تكبير وتدوير الوردة | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileRoseBadge.tsx | 739 | حذف الموضع | — | profile | ثابت (JSX) | الملف غير محوَّل |  |
| components/ProfileRoseBadge.tsx | 747 | إعادة ضبط | — | profile | ثابت (JSX) | الملف غير محوَّل |  |
| components/ProfileRoseBadge.tsx | 754 | وضع تعديل الوردة: اسحب لتغيير الموضع، وبإصبعين للتكبير والتدوير، ومن المقبض | — | profile | ثابت (JSX) | الملف غير محوَّل |  |
| components/ProfileRoseBadge.tsx | 755 | لتكبير وتدوير دقيقين، وانقر الوردة لإظهار الإطار أو إخفائه، واضغط خارجها للحفظ. | — | profile | ثابت (JSX) | الملف غير محوَّل |  |
| components/ProfileSettingsPreferences.tsx | 186 | [profile settings] تعذرت مزامنة التفضيلات: | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد | سجل تقني (console) |
| components/ProfileSettingsPreferences.tsx | 209 | [profile settings] تعذرت مزامنة اللغة: | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد | سجل تقني (console) |
| components/ProfileSettingsPreferences.tsx | 230 | [profile settings] تعذرت مزامنة الخط: | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد | سجل تقني (console) |
| components/ProfileStoryArchiveView.tsx | 51 | اتصال قاعدة البيانات غير متاح. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileStoryArchiveView.tsx | 90 | أعاد الخادم صفحة بلا قصص جديدة؛ تحقق من دعم p_offset في aani_get_my_story_archive. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileStoryArchiveView.tsx | 107 | [profile archive] تعذر التحقق من الصفحة التالية بعد السقف: | — | profile | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ProfileStoryArchiveView.tsx | 116 | يعرض الأرشيف أول 5000 قصة منتهية؛ هناك قصص أقدم لم تُعرض. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileStoryArchiveView.tsx | 124 | [profile archive] تعذر تحميل ملف صاحب القصص المؤرشفة: | — | profile | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ProfileStoryArchiveView.tsx | 129 | [profile archive] تعذر تحميل أرشيف القصص: | — | profile | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ProfileStoryArchiveView.tsx | 134 | دالة أرشيف القصص غير موجودة في قاعدة البيانات. طبّق ترحيل aani_get_my_story_archive ثم أعد المحاولة. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileStoryArchiveView.tsx | 136 | انتهت الجلسة قبل تحميل الأرشيف. سجّل الدخول ثم أعد المحاولة. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileStoryArchiveView.tsx | 139 | تعذر تحميل أرشيف القصص. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileStoryArchiveView.tsx | 210 | هل أنت متأكد من رغبتك في حذف هذه الستوري؟ | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileStoryArchiveView.tsx | 228 | تم حذف الستوري. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileStoryArchiveView.tsx | 230 | [profile archive] تعذر حذف الستوري: | — | profile | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ProfileStoryArchiveView.tsx | 231 | تعذر حذف الستوري. حاول مرة أخرى. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileStoryArchiveView.tsx | 251 | [profile archive] تعذر تحميل مجموعات أبرز القصص: | — | profile | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ProfileStoryArchiveView.tsx | 252 | تعذر تحميل مجموعات أبرز القصص. يمكنك المحاولة مجدداً. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileStoryArchiveView.tsx | 264 | أبرز القصص | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileStoryArchiveView.tsx | 278 | لم تُرجع قاعدة البيانات القصة المحفوظة. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileStoryArchiveView.tsx | 280 | تمت إضافة القصة إلى أبرز القصص. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileStoryArchiveView.tsx | 283 | [profile archive] تعذر إضافة القصة إلى أبرز القصص: | — | profile | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ProfileStoryArchiveView.tsx | 285 | هذه القصة موجودة بالفعل في هذه المجموعة. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileStoryArchiveView.tsx | 286 | تعذر إضافة القصة إلى أبرز القصص. حاول مرة أخرى. | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileStoryArchiveView.tsx | 320 | فتح القصة المؤرشفة بتاريخ ${new Date(story.created_at).toLocaleDateString('ar')} | — | profile | ديناميكي (template) | الملف غير محوَّل |  |
| components/ProfileStoryArchiveView.tsx | 330 | قصة نصية | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileStoryArchiveView.tsx | 343 | عرض قصة مؤرشفة | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileStoryArchiveView.tsx | 392 | اختيار مجموعة أبرز القصص | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileStoryArchiveView.tsx | 412 | جارٍ الإضافة... | — | profile | ثابت | الملف غير محوَّل |  |
| components/ProfileStoryArchiveView.tsx | 412 | إنشاء مجموعة «أبرز القصص» | — | profile | ثابت | الملف غير محوَّل |  |
| components/PublishErrorPanel.tsx | 99 | توقيع الرفع (خادمنا) | — | common | ثابت | الملف غير محوَّل |  |
| components/PublishErrorPanel.tsx | 100 | ضغط/تجهيز | — | common | ثابت | الملف غير محوَّل |  |
| components/PublishErrorPanel.tsx | 102 | قبل الرفع/الحفظ | — | common | ثابت | الملف غير محوَّل |  |
| components/PublishErrorPanel.tsx | 140 | تفاصيل فشل النشر | — | common | ثابت | الملف غير محوَّل |  |
| components/PublishErrorPanel.tsx | 144 | إغلاق | — | common | ثابت | الملف غير محوَّل |  |
| components/PublishErrorPanel.tsx | 151 | آخر محاولات النشر الفاشلة في هذه الجلسة. النصوص المعروضة هنا وهذه اللوحة وزر النسخ تمر جميعها على حجب الأسرار قبل العرض. لا تُنسخ رموز جلسة  | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PublishErrorPanel.tsx | 157 | نُسخ | — | common | ثابت | الملف غير محوَّل |  |
| components/PublishErrorPanel.tsx | 157 | نسخ التقرير | — | common | ثابت | الملف غير محوَّل |  |
| components/PublishErrorPanel.tsx | 164 | مسح السجل | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PublishErrorPanel.tsx | 191 | مفعّل | — | common | ثابت | الملف غير محوَّل |  |
| components/PublishErrorPanel.tsx | 191 | غير مفعّل | — | common | ثابت | الملف غير محوَّل |  |
| components/PublishErrorPanel.tsx | 192 |  · انتهت المهلة | — | common | ثابت | الملف غير محوَّل |  |
| components/PublishErrorPanel.tsx | 198 | رسالة الواجهة | — | common | ثابت | الملف غير محوَّل |  |
| components/PublishErrorPanel.tsx | 220 | تفاصيل فشل النشر | — | common | ثابت | الملف غير محوَّل |  |
| components/PublishErrorPanel.tsx | 240 | تفاصيل فشل النشر ({count}) | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/PublishOptionsSheet.tsx | 18 | نص | — | common | ثابت | الملف غير محوَّل |  |
| components/PublishOptionsSheet.tsx | 19 | صورة | — | common | ثابت | الملف غير محوَّل |  |
| components/PublishOptionsSheet.tsx | 20 | فيديو | — | common | ثابت | الملف غير محوَّل |  |
| components/PublishOptionsSheet.tsx | 21 | المزيد | — | common | ثابت | الملف غير محوَّل |  |
| components/PublishOptionsSheet.tsx | 181 | إغلاق قائمة النشر | — | common | ثابت | الملف غير محوَّل |  |
| components/PublishOptionsSheet.tsx | 190 | ماذا تريد أن تنشر؟ | — | common | ثابت | الملف غير محوَّل |  |
| components/PublishOptionsSheet.tsx | 213 | اسحب للأسفل لإغلاق القائمة | — | common | ثابت | الملف غير محوَّل |  |
| components/PushNotificationsControl.tsx | 72 | جارٍ تفعيل الإشعارات لهذا الجهاز… | — | common | ثابت | الملف غير محوَّل |  |
| components/PushNotificationsControl.tsx | 91 | استقبل الرسائل والتفاعلات والمكالمات حتى عند إغلاق التطبيق. | — | common | ثابت | الملف غير محوَّل |  |
| components/PushNotificationsControl.tsx | 101 | تثبيت آني لإشعارات iPhone | — | common | ثابت | الملف غير محوَّل |  |
| components/PushNotificationsControl.tsx | 101 | إشعارات هذا الجهاز | — | common | ثابت | الملف غير محوَّل |  |
| components/PushNotificationsControl.tsx | 111 | تفعيل | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 439 | تعذر حفظ اختيارك. تأكد من تطبيق ترحيل تفاعلات المنشورات في Supabase. | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 444 | ما سبب الإبلاغ عن هذا الريل؟ | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 454 | سبق أن أبلغت عن هذا الريل. | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 454 | تعذر إرسال البلاغ. تأكد من تطبيق ترحيل التفاعلات في Supabase. | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 457 | تم إرسال البلاغ للمراجعة. | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 582 | try { audio.currentTime = soundTrimRange.start; } catch { /* قد يرفض المتصفح الضبط قبل الجهوزية */ } | — | reels | ثابت (JSX) | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 611 | اختر ملف فيديو بدلًا من الصورة. | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 629 | تعذر تعديل الريل. حاول مرة أخرى. | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 636 | هل أنت متأكد من رغبتك في حذف هذا الريل؟ | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 642 | تعذر حذف الريل. حاول مرة أخرى. | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 651 | تعذر حذف الريل. حاول مرة أخرى. | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 731 | [reels] تعذر تحميل الفيديو من مصدره | — | reels | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/ReelSlide.tsx | 759 | {/* مؤشر تحميل خفيف حتى onLoadedData/onCanPlay وأثناء أي تجمد مؤقت للبث */} | — | reels | ثابت (JSX) | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 762 | جارٍ تحميل الفيديو | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 772 | إغلاق استعراض الريل | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 778 | تشغيل الصوت | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 778 | كتم الصوت | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 803 | ${displayName(post.repost_attribution)} أعاد نشر هذا الريل | — | reels | ديناميكي (template) | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 837 | جارٍ رفع الريل | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 837 | جارٍ ضغط الفيديو وتجهيزه | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 837 | جارٍ حفظ الريل | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 837 | تم رفع الريل ونشره | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 837 | تم نشر الريل | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 837 | تعذر نشر الريل | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 843 | تقدم نشر الريل | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 852 | حدث خطأ أثناء نشر الريل. | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 870 | شريط تقدم الفيديو | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 885 | تقدم الفيديو | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 909 | {/* معلومات الحساب فوق الوسيط (تبقى منفصلة عن شريط الصوت في التدفق) */} | — | reels | ثابت (JSX) | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 914 | عرض ملف ${displayName(post.author)} | — | reels | ديناميكي (template) | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 944 | خدمة ترويج المنشورات غير متاحة بعد. | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 955 | {/* الأزرار العائمة على يمين الريل: العمود الأصلي (إعجاب، تعليقات، إعادة نشر، مشاركة، حفظ) */} | — | reels | ثابت (JSX) | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 964 | إلغاء الإعجاب | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 964 | إعجاب | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 976 | عرض قائمة الإعجابات | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 985 | التعليقات | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 991 | إلغاء إعادة النشر | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 991 | إعادة النشر | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 996 | مشاركة | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 1001 | حفظ | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 1006 | {/* التدفق العمودي: الوسيط ثم شريط الصوت ثم الوصف والوسوم */} | — | reels | ثابت (JSX) | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 1015 | الصوت الأصلي | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 1028 | عرض المزيد | — | reels | ثابت (JSX) | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 1050 | الصوت المرفق بالريل | — | reels | ثابت | الملف غير محوَّل |  |
| components/ReelSlide.tsx | 1084 | إغلاق الوصف | — | reels | ثابت | الملف غير محوَّل |  |
| components/RouteNotFound.tsx | 59 | {/* بلا path: يُطابق كل شيء، فلا يُعرض إلا إذا لم يطابق أي مسار أعلاه. */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/SavedPostsView.tsx | 22 | الكل | — | common | ثابت | الملف غير محوَّل |  |
| components/SavedPostsView.tsx | 23 | المنشورات | — | common | ثابت | الملف غير محوَّل |  |
| components/SavedPostsView.tsx | 24 | الصور | — | common | ثابت | الملف غير محوَّل |  |
| components/SavedPostsView.tsx | 25 | الريلز | — | common | ثابت | الملف غير محوَّل |  |
| components/SavedPostsView.tsx | 50 | فتح منشور ${authorName} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/SavedPostsView.tsx | 57 | منشور نصي | — | common | ثابت | الملف غير محوَّل |  |
| components/SavedPostsView.tsx | 63 | صورة من منشور ${authorName} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/SavedPostsView.tsx | 63 | صورة منشورة | — | common | ثابت | الملف غير محوَّل |  |
| components/SavedPostsView.tsx | 89 | ريل محفوظ | — | common | ثابت | الملف غير محوَّل |  |
| components/SavedPostsView.tsx | 89 | صورة محفوظة | — | common | ثابت | الملف غير محوَّل |  |
| components/SavedPostsView.tsx | 138 | تصنيفات العناصر المحفوظة | — | common | ثابت | الملف غير محوَّل |  |
| components/SavedPostsView.tsx | 169 | إعادة المحاولة | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/SavedPostsView.tsx | 179 | شبكة العناصر المحفوظة | — | common | ثابت | الملف غير محوَّل |  |
| components/SavedPostsView.tsx | 196 | عرض المنشور المحفوظ | — | common | ثابت | الملف غير محوَّل |  |
| components/SavedPostsView.tsx | 207 | إغلاق المنشور | — | common | ثابت | الملف غير محوَّل |  |
| components/SettingsModal.tsx | 28 | الإعدادات | — | common | ثابت | الملف غير محوَّل |  |
| components/SettingsModal.tsx | 29 | تعديل الملف الشخصي | — | common | ثابت | الملف غير محوَّل |  |
| components/SettingsModal.tsx | 30 | الخصوصية والأمان | — | common | ثابت | الملف غير محوَّل |  |
| components/SettingsModal.tsx | 31 | المظهر | — | common | ثابت | الملف غير محوَّل |  |
| components/SettingsModal.tsx | 99 | أدخل اسماً لا يتجاوز 120 حرفاً. | — | common | ثابت | الملف غير محوَّل |  |
| components/SettingsModal.tsx | 103 | اسم المستخدم يجب أن يتكون من 3 إلى 32 حرفاً إنجليزياً أو رقماً أو نقطة أو شرطة سفلية. | — | common | ثابت | الملف غير محوَّل |  |
| components/SettingsModal.tsx | 107 | إعدادات الاتصال بقاعدة البيانات غير مكتملة. | — | common | ثابت | الملف غير محوَّل |  |
| components/SettingsModal.tsx | 132 | اسم المستخدم مستخدم بالفعل. | — | common | ثابت | الملف غير محوَّل |  |
| components/SettingsModal.tsx | 134 | تعذر حفظ البيانات الجديدة. طبّق ترحيل بيانات الملف الشخصي في Supabase. | — | common | ثابت | الملف غير محوَّل |  |
| components/SettingsModal.tsx | 135 | تعذر حفظ تعديلات الملف الشخصي. | — | common | ثابت | الملف غير محوَّل |  |
| components/SettingsModal.tsx | 143 | تم تحديث الملف الشخصي. | — | common | ثابت | الملف غير محوَّل |  |
| components/SettingsModal.tsx | 152 | تعذر تحديث خصوصية الحساب. | — | common | ثابت | الملف غير محوَّل |  |
| components/SettingsModal.tsx | 158 | أصبح الحساب خاصاً. | — | common | ثابت | الملف غير محوَّل |  |
| components/SettingsModal.tsx | 158 | أصبح الحساب عاماً. | — | common | ثابت | الملف غير محوَّل |  |
| components/SettingsModal.tsx | 181 | العودة إلى الإعدادات | — | common | ثابت | الملف غير محوَّل |  |
| components/SettingsModal.tsx | 195 | إغلاق الإعدادات | — | common | ثابت | الملف غير محوَّل |  |
| components/SettingsModal.tsx | 249 | تسجيل الخروج | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/SettingsModal.tsx | 259 | الاسم الظاهر | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/SettingsModal.tsx | 263 | اسم المستخدم | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/SettingsModal.tsx | 270 | السيرة الذاتية | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/SettingsModal.tsx | 277 | إظهار الوظيفة في الملف الشخصي العام | — | common | ثابت | الملف غير محوَّل |  |
| components/SettingsModal.tsx | 286 | إظهار المدينة في الملف الشخصي العام | — | common | ثابت | الملف غير محوَّل |  |
| components/SettingsModal.tsx | 295 | إظهار تاريخ الميلاد في الملف الشخصي العام | — | common | ثابت | الملف غير محوَّل |  |
| components/SettingsModal.tsx | 303 | جارٍ الحفظ… | — | common | ثابت | الملف غير محوَّل |  |
| components/SettingsModal.tsx | 303 | حفظ التغييرات | — | common | ثابت | الملف غير محوَّل |  |
| components/SettingsModal.tsx | 314 | الحساب خاص حالياً | — | common | ثابت | الملف غير محوَّل |  |
| components/SettingsModal.tsx | 314 | الحساب عام حالياً | — | common | ثابت | الملف غير محوَّل |  |
| components/SettingsModal.tsx | 315 | حساب خاص | — | common | ثابت | الملف غير محوَّل |  |
| components/SharedPostPreview.tsx | 149 | منشور على آني | — | common | ثابت | الملف غير محوَّل |  |
| components/SharedPostPreview.tsx | 153 | تم نسخ رابط المنشور | — | common | ثابت | الملف غير محوَّل |  |
| components/SharedPostPreview.tsx | 171 | معاينة ريل مشترك | — | common | ثابت | الملف غير محوَّل |  |
| components/SharedPostPreview.tsx | 171 | معاينة منشور مصور | — | common | ثابت | الملف غير محوَّل |  |
| components/SharedPostPreview.tsx | 171 | معاينة منشور نصي | — | common | ثابت | الملف غير محوَّل |  |
| components/SharedPostPreview.tsx | 179 | معاينة منشور مشترك | — | common | ثابت | الملف غير محوَّل |  |
| components/SharedPostPreview.tsx | 181 | منشور نصي على آني | — | common | ثابت | الملف غير محوَّل |  |
| components/SharedPostPreview.tsx | 186 | ريل | — | common | ثابت | الملف غير محوَّل |  |
| components/SharedPostPreview.tsx | 186 | منشور | — | common | ثابت | الملف غير محوَّل |  |
| components/SharedPostPreview.tsx | 186 | نص | — | common | ثابت | الملف غير محوَّل |  |
| components/SharedPostPreview.tsx | 210 | منشور على آني | — | common | ثابت | الملف غير محوَّل |  |
| components/SharedPostPreview.tsx | 215 | منشور على آني | — | common | ثابت | الملف غير محوَّل |  |
| components/SharedPostPreview.tsx | 237 | فيديو من المشاركة | — | common | ثابت | الملف غير محوَّل |  |
| components/SharedPostPreview.tsx | 239 | صورة من المشاركة | — | common | ثابت | الملف غير محوَّل |  |
| components/SharedPostPreview.tsx | 260 | {/* صورة الناشر خارج الفقاعة يميناً، بمحاذاة وسط كرت الوسائط */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/SharedPostPreview.tsx | 265 | {/* فقاعة الرسالة: إطار ثابت 3:4 يضم الوسائط (9:16 للريلز، ونسبة الصورة | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/SharedPostPreview.tsx | 266 | الأصلية عبر object-contain) وشريط النص المحجوز، بلا تغيّر في المقاس */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/SharedPostPreview.tsx | 282 | {/* حاجز ارتفاع بنسبة 3:4 (padding نسبة إلى العرض) بدل aspect-ratio: | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/SharedPostPreview.tsx | 283 | يحسم الارتفاع من العرض في WebKit أيضاً قبل تحميل أي وسيط. */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/SharedPostPreview.tsx | 310 | منشور على آني | — | common | ثابت | الملف غير محوَّل |  |
| components/SharedPostPreview.tsx | 315 | {/* شعار/أيقونة أعلى الزاوية */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/SharedPostPreview.tsx | 320 | {/* زر التشغيل في منتصف الوسائط */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/SharedPostPreview.tsx | 332 | {/* زر كتم الصوت أسفل اليسار (للريلز) */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/SharedPostPreview.tsx | 341 | إلغاء الكتم | — | common | ثابت | الملف غير محوَّل |  |
| components/SharedPostPreview.tsx | 341 | كتم الصوت | — | common | ثابت | الملف غير محوَّل |  |
| components/SharedPostPreview.tsx | 380 | {/* أيقونة المشاركة خارج الفقاعة على اليسار */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/SharedPostPreview.tsx | 384 | مشاركة المنشور | — | common | ثابت | الملف غير محوَّل |  |
| components/SignedMedia.tsx | 157 | ${MEDIA_FAILED_LABEL}. اضغط لإعادة المحاولة. | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/Skeletons.tsx | 34 | جارٍ تحميل المنشورات | — | common | ثابت | الملف غير محوَّل |  |
| components/Skeletons.tsx | 68 | جارٍ تحميل الملف الشخصي | — | common | ثابت | الملف غير محوَّل |  |
| components/Skeletons.tsx | 112 | جارٍ تحميل الريلز | — | common | ثابت | الملف غير محوَّل |  |
| components/Skeletons.tsx | 122 | {/* معلومات الحساب فوق الوسيط: صورته ثم بنية PostHeaderIdentity نفسها — | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/Skeletons.tsx | 123 | صف الاسم وبجواره شارة التوثيق، ثم اسم المستخدم أسفله. */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/Skeletons.tsx | 138 | {/* الشارة بمقاس خط الاسم نفسه (1.05em) كما في VerifiedBadge */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/Skeletons.tsx | 157 | {/* شريط تقدم الفيديو أسفل مساحة الوسيط — نفس موضع .feed-video-timeline */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/Skeletons.tsx | 161 | {/* عمود الأزرار العائمة على يمين الشريحة — الموضع والحجم والمسافات نفسها */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/Skeletons.tsx | 180 | {/* لوحة التدفق أسفل الصورة: وصف الريل (.reel-caption-row/.reel-caption-preview) */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/Skeletons.tsx | 206 | جارٍ تحميل التعليقات | — | common | ثابت | الملف غير محوَّل |  |
| components/Skeletons.tsx | 224 | جارٍ تحميل المحادثات | — | common | ثابت | الملف غير محوَّل |  |
| components/Skeletons.tsx | 244 | جارٍ تحميل الإشعارات | — | common | ثابت | الملف غير محوَّل |  |
| components/Skeletons.tsx | 251 | {/* صورة المستخدم: دائرة كاملة في الجهة اليمنى (نفس مقاس الكرت الحقيقي) */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/Skeletons.tsx | 253 | {/* نص الإشعار: سطر الاسم + الفعل بمقاس slot مطابق، ثم شارة العدد والوقت */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/Skeletons.tsx | 276 | جارٍ تحميل القائمة | — | common | ثابت | الملف غير محوَّل |  |
| components/Skeletons.tsx | 294 | جارٍ تحميل الشبكة | — | common | ثابت | الملف غير محوَّل |  |
| components/Skeletons.tsx | 305 | جارٍ تحميل المكتبة | — | common | ثابت | الملف غير محوَّل |  |
| components/SoundDetailSheet.tsx | 228 | تفاصيل الصوت | — | common | ثابت | الملف غير محوَّل |  |
| components/SoundDetailSheet.tsx | 235 | رجوع | — | common | ثابت | الملف غير محوَّل |  |
| components/SoundDetailSheet.tsx | 244 | {/* بطاقة الصوت: معاينة + زر الاستخدام */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/SoundDetailSheet.tsx | 250 | جارٍ تحميل الصوت | — | common | ثابت | الملف غير محوَّل |  |
| components/SoundDetailSheet.tsx | 250 | إيقاف المعاينة | — | common | ثابت | الملف غير محوَّل |  |
| components/SoundDetailSheet.tsx | 250 | تشغيل المعاينة | — | common | ثابت | الملف غير محوَّل |  |
| components/SoundDetailSheet.tsx | 274 | استخدام هذا الصوت | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/SoundDetailSheet.tsx | 278 | {/* الفيديوهات المرتبطة بنفس الصوت */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 393 | مكتبة الأصوات | — | common | ثابت | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 404 | {/* شاشة اقتصاص الصوت */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 409 | رجوع للقائمة | — | common | ثابت | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 418 | إغلاق | — | common | ثابت | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 427 | مستخدم | — | common | ثابت | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 430 | {/* زر المعاينة: دائرة 56×56 والأيقونة ممركزة تماماً في المنتصف */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 443 | جارٍ تحميل المعاينة | — | common | ثابت | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 443 | إيقاف معاينة الجزء المختار | — | common | ثابت | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 443 | معاينة الجزء المختار | — | common | ثابت | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 456 | {/* الشريط الزمني الموحد بمقبضين أصغر وأنيقين (32px): الأيسر للبداية والأيمن للنهاية */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 463 | {/* المسار الكامل رمادي خفيف */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 465 | {/* موجة الصوت المفكوكة (Peaks): تُعرض فقط عندما يغطي المقطع المفكوك المدة كاملة */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 469 | {/* الأطراف الخارجية خارج المقبضين أدكن قليلاً */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 478 | {/* الجزء المحصور بين المقبضين أورانج بارز */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 490 | مقبض زمن البداية sound_trim_start | — | common | ثابت | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 490 | مقبض زمن النهاية sound_trim_end | — | common | ثابت | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 500 | {/* فقاعة الوقت الحي فوق المقبض أثناء السحب */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 518 | اسحب المقبضين لتحديد الجزء — الحد الأقصى {MAX_TRIM_SECONDS} ثانية، والجميع سيسمع نفس الجزء بعد النشر. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 529 | استخدام هذا الجزء | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 536 | استخدام الصوت كاملاً | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 540 | {/* عنصر قياس المدة الكاملة (منفصل عن المعاينة حتى لا يفسدها ترميز #t=) */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 569 | {/* قائمة مكتبة الأصوات */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 574 | رجوع | — | common | ثابت | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 583 | إغلاق مكتبة الأصوات | — | common | ثابت | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 597 | ابحث باسم الصوت أو اسم صاحبه | — | common | ثابت | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 612 | لا نتائج مطابقة لبحثك. | — | common | ثابت | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 612 | لا أصوات بعد — تنشر الأصوات تلقائياً من فيديوهات المستخدمين. | — | common | ثابت | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 621 | {/* زر المعاينة: دائرة 56×56 والأيقونة ممركزة تماماً في المنتصف */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 623 | اضغط للتشغيل | — | common | ثابت | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 636 | جارٍ تحميل الصوت | — | common | ثابت | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 636 | اضغط للتشغيل | — | common | ثابت | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 636 | إيقاف المعاينة | — | common | ثابت | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 636 | تشغيل المعاينة | — | common | ثابت | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 648 | مستخدم | — | common | ثابت | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 660 | اضغط لسماع الصوت | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/SoundPickerSheet.tsx | 670 | استخدام | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/StickerStudio.tsx | 66 | تعذر تجهيز الصورة للتحرير. | — | common | ثابت | الملف غير محوَّل |  |
| components/StickerStudio.tsx | 84 | تعذر فتح الصورة المحددة. | — | common | ثابت | الملف غير محوَّل |  |
| components/StickerStudio.tsx | 163 | ارسم خطاً مغلقاً حول العنصر أولاً. | — | common | ثابت | الملف غير محوَّل |  |
| components/StickerStudio.tsx | 235 | لم يتم العثور على خلفية متصلة بحواف الصورة. جرّب القص الحر أو ارفع الحساسية. | — | common | ثابت | الملف غير محوَّل |  |
| components/StickerStudio.tsx | 255 | هذا المتصفح لا يدعم تصدير WebP. اختر PNG. | — | common | ثابت | الملف غير محوَّل |  |
| components/StickerStudio.tsx | 255 | تعذر إنشاء ملف PNG شفاف. | — | common | ثابت | الملف غير محوَّل |  |
| components/StickerStudio.tsx | 259 | تعذر حفظ الملصق. | — | common | ثابت | الملف غير محوَّل |  |
| components/StickerStudio.tsx | 273 | استوديو إنشاء الملصقات | — | common | ثابت | الملف غير محوَّل |  |
| components/StickerStudio.tsx | 278 | العودة إلى الملصقات | — | common | ثابت | الملف غير محوَّل |  |
| components/StickerStudio.tsx | 280 | إغلاق الاستوديو | — | common | ثابت | الملف غير محوَّل |  |
| components/StickerStudio.tsx | 288 | معاينة الصورة. اسحب حول العنصر لرسم حدود الملصق | — | common | ثابت | الملف غير محوَّل |  |
| components/StickerStudio.tsx | 309 | صيغة صورة الملصق | — | common | ثابت | الملف غير محوَّل |  |
| components/StickerStudio.tsx | 316 | حفظ الملصق {outputFormat.toUpperCase()} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoriesBar.tsx | 82 | [stories] تعذر تحميل ملف صاحب القصة الأصلية: | — | stories | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/StoriesBar.tsx | 110 | [stories] تعذر تضمين صاحب القصة الأصلية: | — | stories | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/StoriesBar.tsx | 120 | [stories] تعذر تحميل القصة الأصلية: | — | stories | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/StoriesBar.tsx | 221 | [story views] تعذر تسجيل المشاهدة: | — | stories | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/StoriesBar.tsx | 388 | الأصدقاء المقربون | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoriesBar.tsx | 397 | مدة عرض الستوري | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoriesBar.tsx | 402 | قص الوسيط | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoriesBar.tsx | 405 | اختر صورة أو فيديو أولاً | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoriesBar.tsx | 439 | الصوت المختار | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoriesBar.tsx | 446 | تم اختيار الصوت: ${sound.title} | — | stories | ديناميكي (template) | الملف غير محوَّل |  |
| components/StoriesBar.tsx | 1082 | هذه القصة لم تعد متاحة لإعادة المشاركة | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoriesBar.tsx | 1262 | اختر صورة لإضافتها كملصق | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoriesBar.tsx | 1266 | حجم صورة الملصق يجب ألا يتجاوز 20 ميغابايت | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoriesBar.tsx | 1750 | [story likes] تعذر تحميل حالة الإعجاب: | — | stories | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/StoriesBar.tsx | 1756 | [story likes] تعذر تحميل حالة الإعجاب: | — | stories | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/StoriesBar.tsx | 1844 | [stories] لم يصبح وسيط القصة جاهزاً خلال المهلة، يبدأ المؤقت: | — | stories | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/StoriesBar.tsx | 1890 | [stories] فيديو القصة غير قابل للتشغيل، مسار احتياطي قصير: | — | stories | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/StoriesBar.tsx | 2141 | هل أنت متأكد من رغبتك في حذف هذه الستوري؟ | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoriesBar.tsx | 2278 | سيُستخدم أول وسيط مختار لنشر القصة | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoriesBar.tsx | 2313 | اختيار صورة كملصق للقصة | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoriesBar.tsx | 2321 | اختيار صورة أو فيديو للقصة | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoriesBar.tsx | 2521 | تمت الإشارة إلى ${displayName(people[0])} | — | stories | ديناميكي (template) | الملف غير محوَّل |  |
| components/StoriesBar.tsx | 2523 | تمت الإشارة إلى ${people.length} أشخاص | — | stories | ديناميكي (template) | الملف غير محوَّل |  |
| components/StoriesBar.tsx | 2682 | تمت الإشارة إلى ${displayName(people[0])} | — | stories | ديناميكي (template) | الملف غير محوَّل |  |
| components/StoriesBar.tsx | 2684 | تمت الإشارة إلى ${people.length} أشخاص | — | stories | ديناميكي (template) | الملف غير محوَّل |  |
| components/StoriesBar.tsx | 2762 | اختر صورة أو فيديو أولاً | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoriesBar.tsx | 2829 | تم قص الصورة | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryComposerSheet.tsx | 27 | الكل | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryComposerSheet.tsx | 28 | الصور | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryComposerSheet.tsx | 29 | الفيديوهات | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryComposerSheet.tsx | 131 | إضافة إلى قصة | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryComposerSheet.tsx | 136 | {/* الرأس */} | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryComposerSheet.tsx | 141 | إغلاق | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryComposerSheet.tsx | 150 | {/* إجراءات سريعة */} | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryComposerSheet.tsx | 164 | الأرشيف | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryComposerSheet.tsx | 172 | النص | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryComposerSheet.tsx | 205 | فتح القصة في العارض | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryComposerSheet.tsx | 266 | فتح القصة | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryComposerSheet.tsx | 276 | {/* التبويبات */} | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryComposerSheet.tsx | 293 | {/* الشبكة */} | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryComposerSheet.tsx | 298 | {/* الكاميرا */} | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryComposerSheet.tsx | 307 | {/* إعادة فتح استوديو الجهاز إن أُغلق المنتقي */} | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryComposerSheet.tsx | 359 | {/* شريط التأكيد */} | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryComposerSheet.tsx | 371 | إضافة إلى قصة{selected.length ? ` (${selected.length})` : ''} | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryCreationEditor.tsx | 254 | معاينة القصة | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryCreationEditor.tsx | 256 | {/* الوسيط يملأ الشاشة بالكامل، والنص داخل لوحة تُسحب وتُكبَّر كوحدة واحدة */} | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryCreationEditor.tsx | 287 | {/* الصورة: تُقفل الإيماءة عليها إذا بدأ اللمس منها */} | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryCreationEditor.tsx | 319 | {/* طبقة لون الفلتر */} | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryCreationEditor.tsx | 331 | {/* طبقة تعتيم متدرجة لإبراز الأدوات فوق الصورة */} | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryCreationEditor.tsx | 339 | {/* كل عبارة طبقة مستقلة؛ النقر يفتح تحرير هذه الطبقة فقط */} | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryCreationEditor.tsx | 396 | لوحة الرسم على الستوري | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryCreationEditor.tsx | 412 | اختر وسيطاً من الاستوديو لعرضه هنا | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryCreationEditor.tsx | 428 | {/* الشريط العلوي — يُخفى تماماً أثناء فتح منتقي الإشارة */} | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryCreationEditor.tsx | 434 | {/* زر الإغلاق: نفس حجم وشكل الأزرار الدائرية في العمود أسفله (36×36، | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryCreationEditor.tsx | 435 | rounded-full)، بإزاحة 6px يميناً ليطابق مركز العمود تماماً | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryCreationEditor.tsx | 436 | (right-2.5 + 36/2) — بلا تغيير في أي زر آخر. */} | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryCreationEditor.tsx | 440 | إغلاق معاينة القصة | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryCreationEditor.tsx | 551 | {/* أسفل الشاشة: قصتك (يمين) + الأصدقاء المقربون (يسار) — تُخفى أثناء فتح منتقي الإشارة */} | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryCreationEditor.tsx | 575 | جارٍ النشر... | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryCreationEditor.tsx | 575 | قصتك | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryCreationEditor.tsx | 584 | الأصدقاء المقربون | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryCreationEditor.tsx | 628 | {/* لوحة تشخيص نشر القصص — Portal مستقل، للتطوير فقط (لا تظهر في الإنتاج) */} | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryCropOverlay.tsx | 87 | تعذر قراءة الصورة من المصدر الخارجي (CORS). لا يمكن قصّها بأمان. | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryCropOverlay.tsx | 88 | انتهت مهلة فك ترميز الصورة. | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryCropOverlay.tsx | 100 | تعذر تحديد أبعاد الصورة الأصلية. | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryCropOverlay.tsx | 108 | تعذر تحميل صورة الستوري من مصدرها الخارجي (CORS). أعد المحاولة أو استخدم صورة محلية. | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryCropOverlay.tsx | 109 | تعذر فك ترميز الصورة لقصّها. | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryCropOverlay.tsx | 118 | انتهت مهلة إنتاج الصورة المقصوصة. | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryCropOverlay.tsx | 125 | تعذر إنتاج ملف الصورة المقصوصة. | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryCropOverlay.tsx | 129 | تعذر إنتاج ملف الصورة المقصوصة. | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryCropOverlay.tsx | 288 | انتظر اكتمال تحميل الصورة قبل القص. | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryCropOverlay.tsx | 294 | تعذر تحديد أبعاد الصورة الأصلية. | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryCropOverlay.tsx | 312 | تعذر تجهيز لوحة القص. | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryCropOverlay.tsx | 326 | الملف المقصوص غير صالح (فارغ أو بنوع غير مدعوم). | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryCropOverlay.tsx | 333 | تعذر إنشاء ملف الصورة المقصوصة. | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryCropOverlay.tsx | 356 | تعذر قص الصورة. حاول مرة أخرى. | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryCropOverlay.tsx | 363 | تغيير حجم إطار القص من الزاوية العلوية اليسرى | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryCropOverlay.tsx | 364 | تغيير حجم إطار القص من الزاوية العلوية اليمنى | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryCropOverlay.tsx | 365 | تغيير حجم إطار القص من الزاوية السفلية اليسرى | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryCropOverlay.tsx | 366 | تغيير حجم إطار القص من الزاوية السفلية اليمنى | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryCropOverlay.tsx | 375 | قص الوسيط | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryCropOverlay.tsx | 442 | إلغاء القص | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryCropOverlay.tsx | 447 | قص الوسيط | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryCropOverlay.tsx | 447 | قص الصورة | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryCropOverlay.tsx | 457 | جارٍ القص... | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryCropOverlay.tsx | 457 | تطبيق القص | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryCropOverlay.tsx | 473 | الأصلية | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryDmCard.tsx | 85 | [story DM card] تعذر تحميل ملف صاحب القصة: | — | stories | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/StoryDmCard.tsx | 88 | [story DM card] تعذر تحميل القصة: | — | stories | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/StoryDmCard.tsx | 118 | تمت الإشارة إليك | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryDmCard.tsx | 128 | هذه القصة لم تعد متاحة | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryDmCard.tsx | 162 | عرض القصة الأصلية | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryDmCard.tsx | 175 | إضافة إلى القصة | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryDmCard.tsx | 175 | إضافة إلى قصتك | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryDmCard.tsx | 179 | هذه القصة لم تعد متاحة | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryDmCard.tsx | 179 | قصة من ${authorLabel} | — | stories | ديناميكي (template) | الملف غير محوَّل |  |
| components/StoryDmCard.tsx | 183 | هذه القصة لم تعد متاحة | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryDmCard.tsx | 183 | قصة من ${authorLabel} | — | stories | ديناميكي (template) | الملف غير محوَّل |  |
| components/StoryEditorTools.tsx | 42 | نص | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryEditorTools.tsx | 43 | ملصق صورة | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryEditorTools.tsx | 44 | موسيقى | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryEditorTools.tsx | 45 | فلاتر | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryEditorTools.tsx | 46 | إشارة | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryEditorTools.tsx | 47 | رسم | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryEditorTools.tsx | 81 | {/* الزر السابع: قائمة أدوات إضافية قابلة للتوسعة */} | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryEditorTools.tsx | 85 | أدوات إضافية | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryEditorTools.tsx | 523 | إغلاق محرر القصة | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryEditorTools.tsx | 524 | إغلاق القصة | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryEditorTools.tsx | 537 | تم | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryEditorTools.tsx | 551 | حجم خط الستوري | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryEditorTools.tsx | 584 | {/* معاينة حيّة للنص بنفس خط/لون/خلفية/حركة القصة */} | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryEditorTools.tsx | 619 | اكتب شيئاً... | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryEditorTools.tsx | 643 | {/* شريط أدوات النص بنمط إنستغرام: الخيارات تنبثق فوقه مباشرة */} | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryEditorTools.tsx | 708 | {/* كبسولة الصوت أعلى أزرار النشر: الاسم + زر الإلغاء (X) يوقف المعاينة ويفرغ الصوت */} | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryEditorTools.tsx | 717 | إزالة الصوت من القصة | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryEditorTools.tsx | 748 | قلم انسيابي | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryEditorTools.tsx | 749 | قلم السهم | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryEditorTools.tsx | 750 | قلم التمييز | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryEditorTools.tsx | 751 | قلم النيون | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryEditorTools.tsx | 752 | ممحاة | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryEditorTools.tsx | 790 | أدوات الرسم | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryEditorTools.tsx | 800 | تراجع عن آخر خطوة رسم | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryEditorTools.tsx | 828 | تم | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryEditorTools.tsx | 843 | سمك القلم | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryEditorTools.tsx | 857 | لون الرسم ${swatch} | — | stories | ديناميكي (template) | الملف غير محوَّل |  |
| components/StoryEditorTools.tsx | 866 | اختيار لون من الصورة | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryEditorTools.tsx | 867 | اختيار لون من الصورة | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryEditorTools.tsx | 877 | اختيار لون مخصص | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryExpirySlider.tsx | 22 | مدة عرض الستوري بالثواني | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryFilterBar.tsx | 22 | سطوع | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryFilterBar.tsx | 23 | تباين | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryFilterBar.tsx | 24 | تشبع | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryFilterBar.tsx | 25 | حرارة | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryFilterBar.tsx | 26 | وضوح | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryFilterBar.tsx | 54 | تعديل | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryFilterBar.tsx | 61 | إعادة | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryFilterBar.tsx | 66 | إغلاق الفلاتر | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryImageSticker.tsx | 42 | مربع | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryImageSticker.tsx | 43 | دائرة | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryImageSticker.tsx | 44 | مستطيل | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryImageSticker.tsx | 45 | مثلث | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryImageSticker.tsx | 46 | قلب | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryImageSticker.tsx | 47 | نجمة | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryImageSticker.tsx | 48 | مُعين | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryImageSticker.tsx | 49 | سداسي | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryImageSticker.tsx | 355 | ملصق صورة بشكل ${shape.label}؛ اضغط لتغيير الشكل | — | stories | ديناميكي (template) | الملف غير محوَّل |  |
| components/StoryMentionPicker.tsx | 146 | الإشارة إلى أشخاص | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryMentionPicker.tsx | 154 | {selectedList.length} محدد | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryMentionPicker.tsx | 164 | تم | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryMentionPicker.tsx | 169 | إغلاق | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryMentionPicker.tsx | 184 | ابحث بالاسم أو اسم المستخدم | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryMentionPicker.tsx | 242 | تحميل المزيد | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryTextToolbar.tsx | 123 | {/* لوحة الخطوط: قائمة تمرير أفقية فوق الشريط */} | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryTextToolbar.tsx | 134 | خطوط عربية | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryTextToolbar.tsx | 164 | {/* لوحة الألوان */} | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryTextToolbar.tsx | 172 | لون ${color} | — | stories | ديناميكي (template) | الملف غير محوَّل |  |
| components/StoryTextToolbar.tsx | 194 | لون مخصص / قطارة | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryTextToolbar.tsx | 200 | اختيار لون مخصص | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryTextToolbar.tsx | 207 | {/* لوحة حركات النص */} | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryTextToolbar.tsx | 225 | {/* الشريط: من اليسار إلى اليمين — Aa، الألوان، الحركات، المحاذاة، الخلفية، مكان الأيقونة القادمة */} | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryTextToolbar.tsx | 233 | تعديل الخط | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryTextToolbar.tsx | 243 | ألوان النص | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryTextToolbar.tsx | 263 | حركات النص | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryTextToolbar.tsx | 284 | خلفية النص: ${backgroundLabel} | — | stories | ديناميكي (template) | الملف غير محوَّل |  |
| components/StoryTextToolbar.tsx | 298 | {/* مكان محجوز للأيقونة القادمة */} | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/StoryTextToolbar.tsx | 302 | أيقونة قادمة | — | stories | ثابت | الملف غير محوَّل |  |
| components/StoryViewer.tsx | 301 | عارض القصص | — | stories | ثابت | الملف غير محوَّل |  |
| components/TwemojiText.tsx | 20 | الوجوه والمشاعر | — | common | ثابت | الملف غير محوَّل |  |
| components/TwemojiText.tsx | 21 | الأشخاص والجسم | — | common | ثابت | الملف غير محوَّل |  |
| components/TwemojiText.tsx | 22 | الحيوانات والطبيعة | — | common | ثابت | الملف غير محوَّل |  |
| components/TwemojiText.tsx | 23 | الطعام والشراب | — | common | ثابت | الملف غير محوَّل |  |
| components/TwemojiText.tsx | 24 | السفر والأماكن | — | common | ثابت | الملف غير محوَّل |  |
| components/TwemojiText.tsx | 25 | الأنشطة | — | common | ثابت | الملف غير محوَّل |  |
| components/TwemojiText.tsx | 26 | الأشياء | — | common | ثابت | الملف غير محوَّل |  |
| components/TwemojiText.tsx | 27 | الرموز | — | common | ثابت | الملف غير محوَّل |  |
| components/TwemojiText.tsx | 28 | الأعلام | — | common | ثابت | الملف غير محوَّل |  |
| components/UserIdentity.tsx | 76 | {/* الاسم كاملاً في سطر واحد دائماً: بلا التفاف ولا سطرين ولا truncate/ellipsis | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/UserIdentity.tsx | 77 | ولا قصّ؛ وإن لم يتسع بجانب المجاور أخذ المكوّن السطر كاملاً (flex-basis: | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/UserIdentity.tsx | 78 | 100%) ونزل المجاور — التاريخ/الشارة/الأزرار — إلى سطر آخر، ثم صغّر الخط | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/UserIdentity.tsx | 79 | عند الحاجة. والشارة مجاورة للاسم خارج صندوق التمرير، فلا تغيب مع اسم | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/UserIdentity.tsx | 80 | طويل يُمرَّر أفقياً ولا تُضغط ولا تُخفى. */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/UserIdentity.tsx | 106 | style={nameBaseFontSize ? { /* font-scale: off — الحجم الأساسي مشتق من الخط المحسوم المحجَّم مسبقاً */ fontSize: `${nameBaseFontSize}px` } : | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/UserSuggestionCard.tsx | 58 | مستخدم | — | search | ثابت | الملف غير محوَّل |  |
| components/UserSuggestionCard.tsx | 90 | فتح ملف ${name} | — | search | ديناميكي (template) | الملف غير محوَّل |  |
| components/UserSuggestionCard.tsx | 90 | فتح ملف المستخدم | — | search | ثابت | الملف غير محوَّل |  |
| components/UserSuggestionCard.tsx | 158 | تخطي الاقتراح | — | search | ثابت | الملف غير محوَّل |  |
| components/VerifiedBadge.tsx | 32 | حساب موثّق | — | common | ثابت | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 57 | حر / أصلي | — | common | ثابت | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 256 | تعذر الاتصال بالحسابات الآن. | — | common | ثابت | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 280 | تعذر تحميل الحسابات. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 292 | تعذر تحميل الحسابات. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 325 | تعذر قراءة إطارات الفيديو | — | common | ثابت | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 585 | سيتم الإشارة إلى ${pickedMentions.length} ${pickedMentions.length === 1 ? 'شخص' : 'أشخاص'} في المنشور. | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 707 | معاينة الفيديو المختار | — | common | ثابت | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 735 | إغلاق معاينة الفيديو | — | common | ثابت | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 776 | تغيير إطار القص من الزاوية ${corner} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 830 | الصوت الأصلي مكتوم عند إرفاق موسيقى | — | common | ثابت | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 830 | تشغيل الصوت | — | common | ثابت | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 830 | كتم الصوت | — | common | ثابت | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 852 | تحديد مدة الفيديو | — | common | ثابت | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 861 | شريط الفيديو المصغّر؛ اسحب مقابض التحديد | — | common | ثابت | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 880 | اسحب لتحديد بداية المقطع | — | common | ثابت | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 893 | اسحب لتحديد نهاية المقطع | — | common | ثابت | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 913 | قص إطار الفيديو | — | common | ثابت | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 918 | نسبة أبعاد الفيديو | — | common | ثابت | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 936 | تكبير إطار الفيديو | — | common | ثابت | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 951 | تغيير غلاف الفيديو | — | common | ثابت | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 958 | معاينة الغلاف | — | common | ثابت | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 963 | التقاط إطار من الفيديو | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 966 | من الجهاز | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 981 | إزالة الغلاف | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 988 | الإشارة إلى حساب | — | common | ثابت | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 994 | {pickedMentions.length} محدد | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 998 | إغلاق اختيار الإشارة | — | common | ثابت | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 1008 | ابحث بالاسم أو اسم المستخدم | — | common | ثابت | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 1053 | تغيير الصوت من مكتبة الأصوات | — | common | ثابت | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 1053 | اختيار صوت من مكتبة الأصوات | — | common | ثابت | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 1055 | الصوت مرفق | — | common | ثابت | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 1055 | موسيقى | — | common | ثابت | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 1076 | {/* الصوت المختار من مكتبة أصوات التطبيق: يظهر قبل «التالي» ويمكن إزالته */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 1082 | إزالة الصوت | — | common | ثابت | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 1088 | {/* التشغيل المباشر: الصوت المختار يعمل تلقائياً ومتزامناً مع المعاينة */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/VideoPreviewModal.tsx | 1104 | سيتم الإشارة إلى {mentionNotice} في المنشور. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/account/AccountSettingsPanel.tsx | 85 | تطبيق المصادقة | — | common | ثابت | الملف غير محوَّل |  |
| components/account/AccountSettingsPanel.tsx | 151 | تعذر تحديث حالة التحقق بخطوتين على الخادم. | — | common | ثابت | الملف غير محوَّل |  |
| components/account/AccountSettingsPanel.tsx | 167 | امسح رمز QR بتطبيق المصادقة، ثم أدخل الرمز لتأكيد التفعيل. | — | common | ثابت | الملف غير محوَّل |  |
| components/account/AccountSettingsPanel.tsx | 187 | تم تفعيل التحقق بخطوتين. ستحتاج الرمز عند كل دخول جديد. | — | common | ثابت | الملف غير محوَّل |  |
| components/account/AccountSettingsPanel.tsx | 207 | تم تعطيل التحقق بخطوتين بعد إثبات الرمز. | — | common | ثابت | الملف غير محوَّل |  |
| components/account/AccountSettingsPanel.tsx | 239 | تم تعطيل الحساب مؤقتاً، لكن ${signOutFailure} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/account/AccountSettingsPanel.tsx | 286 | البريد الجديد | — | common | ثابت | الملف غير محوَّل |  |
| components/account/AccountSettingsPanel.tsx | 293 | جارٍ الإرسال... | — | common | ثابت | الملف غير محوَّل |  |
| components/account/AccountSettingsPanel.tsx | 293 | إرسال رابط التأكيد | — | common | ثابت | الملف غير محوَّل |  |
| components/account/AccountSettingsPanel.tsx | 301 | تغيير كلمة المرور يبقى في مكان واحد: إعدادات الملف الشخصي، بالتحقق من | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/account/AccountSettingsPanel.tsx | 302 | كلمة المرور الحالية ثم التحديث. لا نُكرّر النموذج هنا لتفادي واجهتين | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/account/AccountSettingsPanel.tsx | 303 | متعارضتين، وقد بقي سلوكه كما هو. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/account/AccountSettingsPanel.tsx | 316 | مفعّل | — | common | ثابت | الملف غير محوَّل |  |
| components/account/AccountSettingsPanel.tsx | 316 | غير مفعّل | — | common | ثابت | الملف غير محوَّل |  |
| components/account/AccountSettingsPanel.tsx | 324 | جارٍ التحضير... | — | common | ثابت | الملف غير محوَّل |  |
| components/account/AccountSettingsPanel.tsx | 324 | تفعيل التحقق بخطوتين | — | common | ثابت | الملف غير محوَّل |  |
| components/account/AccountSettingsPanel.tsx | 330 | رمز QR لتطبيق المصادقة | — | common | ثابت | الملف غير محوَّل |  |
| components/account/AccountSettingsPanel.tsx | 337 | الرمز المكوّن من 6 أرقام | — | common | ثابت | الملف غير محوَّل |  |
| components/account/AccountSettingsPanel.tsx | 344 | جارٍ التحقق... | — | common | ثابت | الملف غير محوَّل |  |
| components/account/AccountSettingsPanel.tsx | 344 | تأكيد التفعيل | — | common | ثابت | الملف غير محوَّل |  |
| components/account/AccountSettingsPanel.tsx | 356 | الرمز الحالي لتعطيل العامل | — | common | ثابت | الملف غير محوَّل |  |
| components/account/AccountSettingsPanel.tsx | 363 | جارٍ التعطيل... | — | common | ثابت | الملف غير محوَّل |  |
| components/account/AccountSettingsPanel.tsx | 363 | تعطيل التحقق بخطوتين | — | common | ثابت | الملف غير محوَّل |  |
| components/account/AccountSettingsPanel.tsx | 384 | جارٍ إنهاء الجلسات... | — | common | ثابت | الملف غير محوَّل |  |
| components/account/AccountSettingsPanel.tsx | 384 | تسجيل الخروج من جميع الأجهزة الأخرى | — | common | ثابت | الملف غير محوَّل |  |
| components/account/AccountSettingsPanel.tsx | 393 | جارٍ التعطيل... | — | common | ثابت | الملف غير محوَّل |  |
| components/account/AccountSettingsPanel.tsx | 393 | تعطيل الحساب | — | common | ثابت | الملف غير محوَّل |  |
| components/account/AccountSettingsPanel.tsx | 413 | جارٍ الحذف... | — | common | ثابت | الملف غير محوَّل |  |
| components/account/AccountSettingsPanel.tsx | 413 | حذف نهائي | — | common | ثابت | الملف غير محوَّل |  |
| components/ads/AdFrame.tsx | 160 | إعلان | — | ads | ثابت | الملف غير محوَّل |  |
| components/ads/AdFrame.tsx | 164 | إعلان | — | ads | ثابت (JSX) | الملف غير محوَّل |  |
| components/ads/NativeAdFrame.tsx | 521 | إعلان | — | ads | ثابت | الملف غير محوَّل |  |
| components/ads/PopularityAdBanner.tsx | 549 | إعلان | — | ads | ثابت | الملف غير محوَّل |  |
| components/ads/PopularityAdBanner.tsx | 558 | إعلان | — | ads | ثابت (JSX) | الملف غير محوَّل |  |
| components/ads/PopularityAdBanner.tsx | 563 | {/* المساحة التي يرسم فوقها SDK جوجل الإعلان داخل النافذة. */} | — | ads | ثابت (JSX) | الملف غير محوَّل |  |
| components/ads/ReelAdSlide.tsx | 491 | إعلان | — | ads | ثابت | الملف غير محوَّل |  |
| components/ads/ReelAdSlide.tsx | 498 | إعلان | — | ads | ثابت (JSX) | الملف غير محوَّل |  |
| components/ads/StoryAdOverlay.tsx | 149 | إعلان القصص | — | ads | ثابت | الملف غير محوَّل |  |
| components/ads/StoryAdOverlay.tsx | 153 | {/* الرأس وزر التخطّي مع الإعلان نفسه فقط: أثناء الطلب لا غلاف أسود فوق | — | ads | ثابت (JSX) | الملف غير محوَّل |  |
| components/ads/StoryAdOverlay.tsx | 154 | القصة ولا شاشة انتظار. */} | — | ads | ثابت (JSX) | الملف غير محوَّل |  |
| components/ads/StoryAdOverlay.tsx | 163 | تخطّي | — | ads | ثابت (JSX) | الملف غير محوَّل |  |
| components/ads/StoryAdOverlay.tsx | 167 | {/* تشخيص الفشل المؤقت (Debug وحده): بلا data-ad-placement فلا يُعدّ غلاف إعلان. */} | — | ads | ثابت (JSX) | الملف غير محوَّل |  |
| components/auth/ProfileFormFields.tsx | 182 | تاريخ الميلاد | — | auth | ثابت (JSX) | الملف غير محوَّل |  |
| components/auth/ProfileFormFields.tsx | 195 | اليوم | — | auth | ثابت (JSX) | الملف غير محوَّل |  |
| components/auth/ProfileFormFields.tsx | 207 | يوم الميلاد | — | auth | ثابت | الملف غير محوَّل |  |
| components/auth/ProfileFormFields.tsx | 225 | الشهر | — | auth | ثابت (JSX) | الملف غير محوَّل |  |
| components/auth/ProfileFormFields.tsx | 237 | شهر الميلاد | — | auth | ثابت | الملف غير محوَّل |  |
| components/auth/ProfileFormFields.tsx | 255 | السنة | — | auth | ثابت (JSX) | الملف غير محوَّل |  |
| components/auth/ProfileFormFields.tsx | 267 | سنة الميلاد | — | auth | ثابت | الملف غير محوَّل |  |
| components/auth/ProfileFormFields.tsx | 285 | الجنس | — | auth | ثابت (JSX) | الملف غير محوَّل |  |
| components/auth/ProfileFormFields.tsx | 303 | اختر الجنس | — | auth | ثابت | الملف غير محوَّل |  |
| components/auth/ProfileFormFields.tsx | 323 | أوافق على{' '} | — | auth | ثابت (JSX) | الملف غير محوَّل |  |
| components/auth/ProfileFormFields.tsx | 325 | {' '}و{' '} | — | auth | ثابت (JSX) | الملف غير محوَّل |  |
| components/branding/aaniWelcomeTimeline.ts | 43 | أهلاً بك في آني | — | common | ثابت | الملف غير محوَّل |  |
| components/comments/CommentComposer.tsx | 96 | إلغاء الرد | — | comments | ثابت | الملف غير محوَّل |  |
| components/comments/CommentComposer.tsx | 108 | {/* زر الإرسال في أقصى اليمين (مكان صورة الملف الشخصي السابقة): | — | comments | ثابت (JSX) | الملف غير محوَّل |  |
| components/comments/CommentComposer.tsx | 109 | طائرة ورقية بأسلوب تليجرام، ويبقى ظاهراً دائماً لكنه معطل | — | comments | ثابت (JSX) | الملف غير محوَّل |  |
| components/comments/CommentComposer.tsx | 110 | حين لا يوجد نص أو صورة للإرسال. */} | — | comments | ثابت (JSX) | الملف غير محوَّل |  |
| components/comments/CommentComposer.tsx | 115 | نشر التعليق | — | comments | ثابت | الملف غير محوَّل |  |
| components/comments/CommentComposer.tsx | 133 | اختيار ملصق | — | comments | ثابت | الملف غير محوَّل |  |
| components/comments/CommentComposer.tsx | 141 | إضافة ${sticker} | — | comments | ديناميكي (template) | الملف غير محوَّل |  |
| components/comments/CommentComposer.tsx | 155 | اكتب رداً... | — | comments | ثابت | الملف غير محوَّل |  |
| components/comments/CommentComposer.tsx | 155 | إضافة تعليق... | — | comments | ثابت | الملف غير محوَّل |  |
| components/comments/CommentComposer.tsx | 159 | اكتب رداً | — | comments | ثابت | الملف غير محوَّل |  |
| components/comments/CommentComposer.tsx | 159 | إضافة تعليق | — | comments | ثابت | الملف غير محوَّل |  |
| components/comments/CommentComposer.tsx | 167 | إشارة @ | — | comments | ثابت | الملف غير محوَّل |  |
| components/comments/CommentComposer.tsx | 168 | إضافة إشارة | — | comments | ثابت | الملف غير محوَّل |  |
| components/comments/CommentComposer.tsx | 177 | ملصقات | — | comments | ثابت | الملف غير محوَّل |  |
| components/comments/CommentComposer.tsx | 178 | اختيار ملصق | — | comments | ثابت | الملف غير محوَّل |  |
| components/comments/CommentMediaPicker.tsx | 18 | إرفاق صورة | — | comments | ثابت | الملف غير محوَّل |  |
| components/comments/CommentMediaPicker.tsx | 19 | إرفاق صورة | — | comments | ثابت | الملف غير محوَّل |  |
| components/comments/CommentMediaPicker.tsx | 36 | حجم الصورة يجب ألا يتجاوز 10 ميغابايت | — | comments | ثابت | الملف غير محوَّل |  |
| components/comments/CommentMediaPreview.tsx | 11 | معاينة الصورة المرفقة | — | comments | ثابت | الملف غير محوَّل |  |
| components/comments/CommentMediaPreview.tsx | 19 | إزالة الصورة | — | comments | ثابت | الملف غير محوَّل |  |
| components/comments/CommentMentionSuggestions.tsx | 25 | اقتراحات المنشن | — | comments | ثابت | الملف غير محوَّل |  |
| components/comments/CommentsList.tsx | 72 | إعادة المحاولة | — | comments | ثابت (JSX) | الملف غير محوَّل |  |
| components/comments/utils.ts | 4 | آ | — | comments | ثابت | الملف غير محوَّل |  |
| components/comments/utils.ts | 13 | آ | — | comments | ثابت | الملف غير محوَّل |  |
| components/error-boundary.tsx | 92 | تعطل جزء من التطبيق | — | errors | ثابت | الملف غير محوَّل |  |
| components/error-boundary.tsx | 94 | حدث خطأ غير متوقع. أعد المحاولة. | — | errors | ثابت | الملف غير محوَّل |  |
| components/gifts/BlueGemGiftAnimation.tsx | 22 | جوهرة زرقاء بأشعة متحركة | — | gifts | ثابت | الملف غير محوَّل |  |
| components/gifts/BlueGemGiftAnimation.tsx | 91 | {/* الأشعة الـ 11 الأصلية */} | — | gifts | ثابت (JSX) | الملف غير محوَّل |  |
| components/gifts/BlueGemGiftAnimation.tsx | 105 | {/* جسم الجوهرة — الأوجه الأصلية والإحداثيات الأصلية */} | — | gifts | ثابت (JSX) | الملف غير محوَّل |  |
| components/gifts/DoubleHeartsGiftAnimation.tsx | 30 | قلبان أحمران متداخلان بتلوين غواش زيتي متجانس | — | gifts | ثابت | الملف غير محوَّل |  |
| components/gifts/DoubleHeartsGiftAnimation.tsx | 117 | {/* القلب الخلفي الأكبر */} | — | gifts | ثابت (JSX) | الملف غير محوَّل |  |
| components/gifts/DoubleHeartsGiftAnimation.tsx | 160 | {/* القلب الأمامي */} | — | gifts | ثابت (JSX) | الملف غير محوَّل |  |
| components/gifts/GiftVisual.tsx | 22 | باقة ورد | — | gifts | ثابت | الملف غير محوَّل |  |
| components/gifts/GiftVisual.tsx | 23 | الأسد الذهبي | — | gifts | ثابت | الملف غير محوَّل |  |
| components/gifts/GiftVisual.tsx | 24 | جوهرة | — | gifts | ثابت | الملف غير محوَّل |  |
| components/gifts/GiftVisual.tsx | 25 | تاج ذهبي | — | gifts | ثابت | الملف غير محوَّل |  |
| components/gifts/GiftVisual.tsx | 26 | تاج | — | gifts | ثابت | الملف غير محوَّل |  |
| components/gifts/GiftVisual.tsx | 43 | وردة | — | gifts | ثابت | الملف غير محوَّل |  |
| components/gifts/GiftVisual.tsx | 44 | قلب | — | gifts | ثابت | الملف غير محوَّل |  |
| components/gifts/GiftVisual.tsx | 53 | النجوم | — | gifts | ثابت | الملف غير محوَّل |  |
| components/gifts/GiftVisual.tsx | 64 | if (/باقة ورد/.test(value)) return '💐'; | — | gifts | ثابت (JSX) | الملف غير محوَّل |  |
| components/gifts/GiftVisual.tsx | 65 | if (/وردة/.test(value)) return '🌹'; | — | gifts | ثابت (JSX) | الملف غير محوَّل |  |
| components/gifts/GiftVisual.tsx | 66 | if (/قلب/.test(value)) return '❤️'; | — | gifts | ثابت (JSX) | الملف غير محوَّل |  |
| components/gifts/GiftVisual.tsx | 67 | if (/تاج/.test(value)) return '👑'; | — | gifts | ثابت (JSX) | الملف غير محوَّل |  |
| components/gifts/GiftVisual.tsx | 68 | if (/ماسة/.test(value)) return '💎'; | — | gifts | ثابت (JSX) | الملف غير محوَّل |  |
| components/gifts/GiftVisual.tsx | 69 | if (/أفعى/.test(value)) return '🐍'; | — | gifts | ثابت (JSX) | الملف غير محوَّل |  |
| components/gifts/GiftVisual.tsx | 70 | if (/صقر/.test(value)) return '🦅'; | — | gifts | ثابت (JSX) | الملف غير محوَّل |  |
| components/gifts/GoldenCrownGiftAnimation.tsx | 38 | تاج ذهبي مبسط | — | gifts | ثابت | الملف غير محوَّل |  |
| components/gifts/GoldenCrownGiftAnimation.tsx | 42 | {/* تدرج ذهبي دافئ وراقٍ قريب من لون الصورة الأصلية */} | — | gifts | ثابت (JSX) | الملف غير محوَّل |  |
| components/gifts/GoldenCrownGiftAnimation.tsx | 50 | {/* تدرج كروي هادئ للرؤوس الخمسة */} | — | gifts | ثابت (JSX) | الملف غير محوَّل |  |
| components/gifts/GoldenCrownGiftAnimation.tsx | 58 | {/* لمعة معدنية هادئة تعبر فوق خطوط التاج كل بضع ثوانٍ */} | — | gifts | ثابت (JSX) | الملف غير محوَّل |  |
| components/gifts/GoldenCrownGiftAnimation.tsx | 69 | {/* توحيد هندسة التاج في مجموعة قابلة لإعادة الاستخدام للّمعان */} | — | gifts | ثابت (JSX) | الملف غير محوَّل |  |
| components/gifts/GoldenCrownGiftAnimation.tsx | 77 | {/* الذراع الأمامي الأيسر والجانب الخارجي المستدق */} | — | gifts | ثابت (JSX) | الملف غير محوَّل |  |
| components/gifts/GoldenCrownGiftAnimation.tsx | 91 | {/* الذراع الأمامي الأيمن والجانب الخارجي المستدق */} | — | gifts | ثابت (JSX) | الملف غير محوَّل |  |
| components/gifts/GoldenCrownGiftAnimation.tsx | 105 | {/* الشوكة اليسرى */} | — | gifts | ثابت (JSX) | الملف غير محوَّل |  |
| components/gifts/GoldenCrownGiftAnimation.tsx | 117 | {/* الشوكة اليمنى */} | — | gifts | ثابت (JSX) | الملف غير محوَّل |  |
| components/gifts/GoldenCrownGiftAnimation.tsx | 129 | {/* القوس السفلي */} | — | gifts | ثابت (JSX) | الملف غير محوَّل |  |
| components/gifts/GoldenCrownGiftAnimation.tsx | 139 | {/* طبقة التاج الذهبي الأساسية */} | — | gifts | ثابت (JSX) | الملف غير محوَّل |  |
| components/gifts/GoldenCrownGiftAnimation.tsx | 142 | {/* لمسات تظليل خفيفة للرؤوس الكروية */} | — | gifts | ثابت (JSX) | الملف غير محوَّل |  |
| components/gifts/GoldenCrownGiftAnimation.tsx | 149 | {/* طبقة الوميض واللمعة المعدنية */} | — | gifts | ثابت (JSX) | الملف غير محوَّل |  |
| components/gifts/GoldenLionGiftAnimation.tsx | 38 | رسم متجه متحرك لرأس أسد هندسي ذهبي بروفيل جانبي | — | gifts | ثابت | الملف غير محوَّل |  |
| components/gifts/GoldenLionGiftAnimation.tsx | 42 | {/* تدرج معدني ذهبي دافئ مع لمعان قطري بطيء ومتواصل */} | — | gifts | ثابت (JSX) | الملف غير محوَّل |  |
| components/gifts/GoldenLionGiftAnimation.tsx | 70 | {/* مجموعة رأس الأسد الهندسي الجانبي (يتجه لليسار) متمركز بدقة داخل 500x500 */} | — | gifts | ثابت (JSX) | الملف غير محوَّل |  |
| components/gifts/GoldenLionGiftAnimation.tsx | 72 | {/* 1. خصلة الجبهة العلوية الصغيرة الحادة (منحنية قليلاً لليمين) */} | — | gifts | ثابت (JSX) | الملف غير محوَّل |  |
| components/gifts/GoldenLionGiftAnimation.tsx | 77 | {/* 2. خصلة اللبدة العلوية الطويلة المنسدلة أفقياً لليمين بطرف مدبب */} | — | gifts | ثابت (JSX) | الملف غير محوَّل |  |
| components/gifts/GoldenLionGiftAnimation.tsx | 79 | {/* 3. جناح اللبدة الخلفي/الأيمن بثلاثة أطراف حادة واضحة (داخلي أسفل اليسار، أوسط يمين، خارجي طويل للأسفل) */} | — | gifts | ثابت (JSX) | الملف غير محوَّل |  |
| components/gifts/GoldenLionGiftAnimation.tsx | 84 | {/* 4. شق العين اللوزي الحاد المائل أسفل خط الحاجب */} | — | gifts | ثابت (JSX) | الملف غير محوَّل |  |
| components/gifts/GoldenLionGiftAnimation.tsx | 86 | {/* 5. الأنف البارز المتصل مباشرة بخط الشفة العلوية المائل لليمين عبر الفم */} | — | gifts | ثابت (JSX) | الملف غير محوَّل |  |
| components/gifts/GoldenLionGiftAnimation.tsx | 88 | {/* 6 & 7. الفك السفلي القوي المفصول بفتحة فم واضحة، متصل بالخد واللحية المتدلية لطرف مدبب أسفل اليسار */} | — | gifts | ثابت (JSX) | الملف غير محوَّل |  |
| components/gifts/GoldenLionGiftAnimation.tsx | 90 | {/* 8. موجة الرقبة/الصدر السفلية الكثيفة الموازية للحية وتنتهي بأخفض نقطة منحنية لليسار */} | — | gifts | ثابت (JSX) | الملف غير محوَّل |  |
| components/gifts/TripleStarsGiftAnimation.tsx | 24 | نجوم ثلاثية متلألئة | — | gifts | ثابت | الملف غير محوَّل |  |
| components/messages/ConversationComposerGate.tsx | 93 | تم إلغاء الحظر. | — | messages | ثابت | الملف غير محوَّل |  |
| components/messages/ConversationComposerGate.tsx | 96 | [messages] تعذر إلغاء الحظر: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/messages/ConversationComposerGate.tsx | 97 | تعذر إلغاء الحظر. حاول مرة أخرى. | — | messages | ثابت | الملف غير محوَّل |  |
| components/messages/ConversationComposerGate.tsx | 129 | جارٍ... | — | messages | ثابت | الملف غير محوَّل |  |
| components/messages/ConversationComposerGate.tsx | 129 | إلغاء الحظر | — | messages | ثابت | الملف غير محوَّل |  |
| components/profile/ProfileContentPreview.tsx | 149 | فتح الريل في عارض الملف الشخصي | — | common | ثابت | الملف غير محوَّل |  |
| components/profile/ProfileContentPreview.tsx | 150 | فتح المنشور في عارض الملف الشخصي | — | common | ثابت | الملف غير محوَّل |  |
| components/profile/ProfileContentPreview.tsx | 191 | منشور | — | common | ثابت | الملف غير محوَّل |  |
| components/profile/ProfileContentPreview.tsx | 227 | أبرز القصص | — | common | ثابت | الملف غير محوَّل |  |
| components/profile/ProfileContentPreview.tsx | 244 | إضافة إلى أبرز القصص | — | common | ثابت | الملف غير محوَّل |  |
| components/profile/ProfileContentPreview.tsx | 261 | عرض مجموعة ${collection.title} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/profile/ProfileContentPreview.tsx | 310 | عرض القصة | — | common | ثابت | الملف غير محوَّل |  |
| components/share/ShareComposerFooter.tsx | 24 | أضف رسالة (اختياري) | — | common | ثابت | الملف غير محوَّل |  |
| components/share/ShareComposerFooter.tsx | 39 | إرسال ({selectedCount}) | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/share/ShareMethodActions.tsx | 46 | إلغاء الإعادة | — | common | ثابت | الملف غير محوَّل |  |
| components/share/ShareMethodActions.tsx | 46 | إعادة النشر | — | common | ثابت | الملف غير محوَّل |  |
| components/share/ShareMethodActions.tsx | 50 | واتساب | — | common | ثابت | الملف غير محوَّل |  |
| components/share/ShareMethodActions.tsx | 51 | إنستغرام | — | common | ثابت | الملف غير محوَّل |  |
| components/share/ShareMethodActions.tsx | 52 | نسخ الرابط | — | common | ثابت | الملف غير محوَّل |  |
| components/share/ShareMethodActions.tsx | 53 | سناب شات | — | common | ثابت | الملف غير محوَّل |  |
| components/share/ShareMethodActions.tsx | 54 | تيليجرام | — | common | ثابت | الملف غير محوَّل |  |
| components/share/ShareMethodActions.tsx | 55 | رسالة نصية | — | common | ثابت | الملف غير محوَّل |  |
| components/share/ShareMethodActions.tsx | 56 | بريد | — | common | ثابت | الملف غير محوَّل |  |
| components/share/ShareMethodActions.tsx | 57 | المزيد | — | common | ثابت | الملف غير محوَّل |  |
| components/share/ShareRecipientList.tsx | 27 | تم اختيار {selected.size} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/share/ShareSheet.tsx | 106 | تعذر الإرسال: لا يوجد اتصال بقاعدة البيانات | — | common | ثابت | الملف غير محوَّل |  |
| components/share/ShareSheet.tsx | 153 | [share] تعذر إرسال الرسالة الخاصة: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/share/ShareSheet.tsx | 162 | تعذر إرسال المنشور. تحقق من الاتصال وحاول مجدداً. | — | common | ثابت | الملف غير محوَّل |  |
| components/share/ShareSheet.tsx | 168 | تم إرسال المنشور | — | common | ثابت | الملف غير محوَّل |  |
| components/share/ShareSheet.tsx | 168 | تم إرسال المنشور إلى ${ok} أشخاص | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/share/ShareSheet.tsx | 169 | تم إرسال المنشور إلى ${ok} من ${recipients.length}، وتعذر إرسال ${failed} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/share/ShareSheet.tsx | 179 | [share] استثناء غير متوقع أثناء تسجيل عداد المشاركة: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/share/ShareSheet.tsx | 182 | [share] لم يُسجَّل عدّاد المشاركة في قاعدة البيانات (الرسائل أُرسلت بنجاح). | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/share/ShareSheet.tsx | 187 | [share] خطأ أثناء الإرسال: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/share/ShareSheet.tsx | 188 | تعذر إرسال المنشور. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| components/share/ShareSheet.tsx | 199 | تم نسخ رابط المنشور | — | common | ثابت | الملف غير محوَّل |  |
| components/share/ShareSheet.tsx | 202 | تعذر نسخ الرابط | — | common | ثابت | الملف غير محوَّل |  |
| components/share/ShareSheet.tsx | 215 | منشور على آني | — | common | ثابت | الملف غير محوَّل |  |
| components/share/ShareSheet.tsx | 229 | منشور على آني | — | common | ثابت | الملف غير محوَّل |  |
| components/share/ShareSheet.tsx | 264 | [share] تعذر تسجيل ملاحظة/إشعار إعادة النشر: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/share/ShareSheet.tsx | 288 | مشاركة المنشور | — | common | ثابت | الملف غير محوَّل |  |
| components/share/ShareSheet.tsx | 347 | mailto:?subject=${encodeURIComponent('منشور على آني')}&body=${encodedText}%20${encodedUrl} | — | common | ديناميكي (template) | الملف غير محوَّل | قالب بريد/رابط |
| components/share/ShareSheetHeader.tsx | 21 | إغلاق | — | common | ثابت | الملف غير محوَّل |  |
| components/share/ShareSheetHeader.tsx | 32 | بحث | — | common | ثابت | الملف غير محوَّل |  |
| components/share/ShareSheetHeader.tsx | 50 | ابحث بالاسم أو اسم المستخدم... | — | common | ثابت | الملف غير محوَّل |  |
| components/share/ShareSheetHeader.tsx | 57 | مسح البحث | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/AaniRefreshIndicator.tsx | 163 | جارٍ تحديث المحتوى | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 74 | تعذر تجهيز معاينة الصورة. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 75 | تعذر قراءة الصورة المختارة. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 96 | تعذر التحقق من حالة تجهيز الفيديو. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 102 | فشلت معالجة الفيديو. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 105 | حالة معالجة الفيديو غير معروفة. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 109 | استغرقت معالجة الفيديو وقتاً أطول من المتوقع. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 143 | تعذر تجهيز مساحة الرسم. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 182 | آني Aani | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 185 | تعذر تجهيز الخلفية التلقائية. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 360 | تم اختيار الصوت: ${detail.title \|\| 'الصوت المختار'} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 374 | تم اختيار الصوت — أضف نصاً أو صورة أو فيديو ثم انشر. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 431 | [push] تعذر فتح وجهة الإشعار: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/shell/Shell.tsx | 1106 | } catch { /* قد يكون التخزين معطلاً في هذا السياق */ } | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 1114 | } catch { /* قد يكون التخزين معطلاً في هذا السياق */ } | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 1167 | [calls] تعذر حفظ سجل المكالمة في المحادثة: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/shell/Shell.tsx | 1228 | [messages] تعذر تأكيد تسليم الرسائل (${rpc}): | — | common | ديناميكي (template) | الملف غير محوَّل | سجل تقني (console) |
| components/shell/Shell.tsx | 1448 | تعذر تجهيز الصور المختارة. حاول اختيارها مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 1508 | [media] تعذر إنشاء غلاف تلقائي للفيديو: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/shell/Shell.tsx | 1644 | إعدادات الاتصال بقاعدة البيانات غير مكتملة في Secrets. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 1662 | إشارات | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 1676 | نص المنشور يتجاوز الحد الأقصى البالغ 2000 حرف. اختصر النص قبل النشر. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 1718 | غلاف | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 1841 | انتهت مهلة النشر (90 ثانية) قبل اكتمال الرفع أو الحفظ. بقيت بيانات المنشور في النموذج — يمكنك إعادة المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 1846 | بدء النشر | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 1856 | أُلغيت محاولة النشر. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 1862 | أُلغيت محاولة النشر. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 1867 | أُلغيت محاولة النشر. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 1886 | [publish] عنوان خدمة الـAPI غير مضبوط: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/shell/Shell.tsx | 1921 | انتهت مهلة النشر (90 ثانية) قبل اكتمال الرفع أو الحفظ. بقيت بيانات المنشور في النموذج — يمكنك إعادة المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 1924 | حدث خطأ غير متوقع أثناء النشر. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 1925 | تعذر نشر المنشور. تحقق من الاتصال ثم حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 1927 | تعذر نشر المنشور. تحقق من الاتصال ثم حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 1939 | ضغط وتجهيز الملف | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 1940 | جلب توقيع الرفع من الخادم | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 1941 | الرفع الفعلي إلى ImageKit | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 1963 | ضغط وتجهيز الملف | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 1964 | استخراج الصوت وربط سجل الأصوات | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 1967 | جلب توقيع الرفع من الخادم | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 1974 | جارٍ تحسين الجودة...${typeof percent === 'number' ?  | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 1976 | جارٍ عزل الصوت...${typeof percent === 'number' ?  | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 1977 | جارٍ الرفع... | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 1982 | التحقق من جلسة الحساب | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 1984 | تعذر التحقق من جلسة الحساب. أعد تسجيل الدخول ثم حاول مجدداً. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 1986 | يجب تسجيل الدخول قبل نشر المحتوى. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 1987 | تغيّر الحساب النشط. حدّث الصفحة ثم أعد المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2005 | إيقاظ الخادم وفحص الجاهزية | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2016 | لم يتم تحديد ملف الفيديو للرفع. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2038 | ضغط وتجهيز الملف | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2044 | ضغط وتجهيز الملف | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2064 | الرفع الفعلي إلى ImageKit | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2076 | غلاف | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2097 | إنشاء سجل media_assets | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2115 | [media] تعذر إنشاء سجل media_assets — المنشور يعمل بدونه | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/shell/Shell.tsx | 2151 | [sound] تعذر فحص سجل الصوت الأصلي — لن يُنشأ سجل جديد لتجنب التكرار. | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/shell/Shell.tsx | 2161 | الصوت الأصلي - ${displayName(profile) \|\| 'المستخدم'} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2191 | استخراج الصوت وربط سجل الأصوات | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2200 | جارٍ عزل الصوت... ${percent}% | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2217 | [sound] الفيديو صامت — لن يُنشأ صوت أصلي. | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/shell/Shell.tsx | 2219 | [sound] تعذر استخراج الصوت — سيُنشأ الصوت من الفيديو الأصلي. | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/shell/Shell.tsx | 2230 | [sound] تعذر إنشاء سجل الصوت الأصلي — المنشور يعمل بدونه. | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/shell/Shell.tsx | 2337 | الاتصال بالخادم بطيء، جارٍ إعادة المحاولة تلقائياً… | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2347 | حفظ المنشور في Supabase (posts.upsert) | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2391 | فشل حفظ المنشور | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2391 | تعذر حفظ المنشور. راجع التفاصيل التشخيصية. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2397 | حفظ المنشور في Supabase (posts.upsert) | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2399 | رفضت قاعدة البيانات حفظ صف المنشور. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2403 | رفضت قاعدة البيانات حفظ المنشور بسبب صلاحيات جدول posts. راجع GRANT وسياسات RLS في Supabase لدور authenticated؛ لم يتم تجاوز الحماية. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2405 | يجب تطبيق الترحيل 20261122000000_post_metadata_chips.sql على قاعدة Supabase قبل نشر الوسوم. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2407 | يجب تطبيق الترحيل 20261126000000_post_destinations.sql على Supabase لفصل منشورات الواجهة عن الريلز. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2409 | قاعدة البيانات تستخدم قيدًا قديمًا للمنشورات. طبّق الترحيل 20261122000000_post_metadata_chips.sql على Supabase ثم أعد المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2411 | فشل حفظ المنشور: ${postError.message} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2420 | حُفظ المنشور بلا عمود الوجهة: طبّق الترحيل 20261126000000_post_destinations.sql على Supabase ليظهر الريل في تبويب الريلز. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2428 | التحقق من الصف المحفوظ | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2438 | [reels] تعذر التحقق من صف المنشور بعد النشر | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/shell/Shell.tsx | 2445 | [reels] المنشور محفوظ لكن قراءته من posts أعادت لا شيء (RLS/SELECT) | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/shell/Shell.tsx | 2446 | تم حفظ المنشور لكن قاعدة البيانات لا تسمح بقراءته؛ راجع سياسة SELECT في جدول posts. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2449 | [reels] صف المنشور المحفوظ | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/shell/Shell.tsx | 2451 | [reels] destination المحفوظ لا يطابق المطلوب | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/shell/Shell.tsx | 2454 | [reels] media_url فارغ في الصف المحفوظ — سيعرض الريل شاشة سوداء | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/shell/Shell.tsx | 2458 | [reels] فشل التحقق من صف المنشور بعد النشر | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/shell/Shell.tsx | 2467 | معالجة الفيديو بعد الحفظ | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2472 | تعذر التحقق من جلسة المستخدم لبدء معالجة الفيديو. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2486 | تعذر تجهيز نسخة الفيديو المعالجة. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2504 | تعذر تجهيز نسخة الفيديو المعالجة. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2512 | [media] تعذرت معالجة الفيديو بعد نشر الأصل: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/shell/Shell.tsx | 2513 | تم نشر الفيديو الأصلي، لكن تعذرت معالجة نسخة التشغيل. الأصل محفوظ ويمكن تشغيله. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2559 | فشل نشر المنشور | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2559 | تعذر نشر المنشور. راجع التفاصيل التشخيصية ثم أعد المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2645 | {/* مؤشر التحديث الموحّد: طبقة بصرية ثابتة بلا تدفق صفحات — لا تدفع المحتوى | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2646 | ولا تعترض اللمس، وتظهر أثناء التحديث الفعلي وحده في الصفحات الخمس. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2647 | موضعه في الرئيسية يُقاس من شعار Ani نفسه في الهيدر (أسفله مباشرة)، | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2648 | ويبقى في البحث والريلز أسفل صف الهيدر كما كان. */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2814 | {/* مستضيف دائم لشريط القصص وعارضها: يبقى مُركَّباً في كل الصفحات (الرئيسية، | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2815 | الملف الشخصي، الرسائل...) فلا يبقى طلب فتح ستوري معلّقاً حتى العودة | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2816 | للرئيسية. شريط القصص نفسه يُعرض داخل الشريط العلوي عبر بوابة، والعارض | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/shell/Shell.tsx | 2817 | طبقة مستقلة فوق الصفحة الحالية بلا أي تغيير في المسار. */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/shell/ShellTopBar.tsx | 41 | فتح خيارات النشر | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/ShellTopBar.tsx | 45 | الإعدادات | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/ShellTopBar.tsx | 49 | الإشعارات | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/ShellTopBar.tsx | 60 | {/* مساحة تعويضية ثابتة للشريط العلوي (بصري فقط) */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/shell/UnifiedTopBar.tsx | 48 | {/* زر الأشخاص القريبون: أول عنصر في الصف = أقصى اليمين في RTL، | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/shell/UnifiedTopBar.tsx | 49 | مصفوف على نفس خط الوسط مع الشعار وأزرار (+ وجرس) — أيقونة شفافة بلا خلفية */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/shell/UnifiedTopBar.tsx | 53 | الأشخاص القريبون | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/UnifiedTopBar.tsx | 66 | {/* دبوس الموقع الأبيض */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/shell/UnifiedTopBar.tsx | 71 | {/* مجموعة الأشخاص السوداء داخل الدبوس */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/shell/UnifiedTopBar.tsx | 90 | Ani آني | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/UnifiedTopBar.tsx | 91 | {/* الشعار الكامل Ani في منتصف الهيدر الرئيسي وحده (A ثم n ثم i)؛ | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/shell/UnifiedTopBar.tsx | 92 | ومؤشر التحديث المتحرك شعار Ani صغير مستقل في Shell تحت الهيدر. */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/shell/UnifiedTopBar.tsx | 100 | الإعدادات | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/UnifiedTopBar.tsx | 110 | الإشعارات | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/UnifiedTopBar.tsx | 124 | إضافة | — | common | ثابت | الملف غير محوَّل |  |
| components/shell/UnifiedTopBar.tsx | 132 | {/* موضع شريط القصص: StoriesBar يُرسل شريطه هنا عبر بوابة، فيبقى هو | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/shell/UnifiedTopBar.tsx | 133 | نفسه مُركَّباً في كل الصفحات مع عارضه بدل أن يختفي مع هذا الشريط. */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/stories/StoriesStrip.tsx | 32 | مستخدم | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/StoriesStrip.tsx | 71 | {/* قصتك */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/stories/StoriesStrip.tsx | 89 | جارٍ نشر القصة ${uploadProgress}% | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/stories/StoriesStrip.tsx | 94 | {/* الحلقة على الإطار الخارجي (نصف قطر أكبر من إطار الصورة) فلا تلامس الصورة */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/stories/StoriesStrip.tsx | 112 | أصدقاء مقربون | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/StoriesStrip.tsx | 125 | إضافة ستوري جديدة | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/StoriesStrip.tsx | 133 | {/* قصص المتابَعين */} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/stories/StoriesStrip.tsx | 155 | أصدقاء مقربون | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/StoryReplyCard.tsx | 300 | إعادة المحاولة | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| components/stories/StoryReplyCard.tsx | 316 | عرض الستوري | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/StoryReplyCard.tsx | 326 | تعذر تحميل معاينة الستوري | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/StoryReplyCard.tsx | 327 | انتهت صلاحية الستوري | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/StoryReplyCard.tsx | 336 | رددت على قصته | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/StoryReplyCard.tsx | 336 | ردّ على قصتك | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/storiesData.ts | 35 | تعذر تحديد الحساب. | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/storiesData.ts | 45 | تعذر تحميل قائمة المتابَعين. | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/storiesData.ts | 87 | تعذر جلب القصص. | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/storiesData.ts | 105 | تعذر تحميل ملفات أصحاب القصص. | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoriesData.ts | 93 | [stories] تعذر تحميل قائمة المتابَعين: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/stories/useStoriesData.ts | 95 | تعذر تحميل قائمة المتابَعين: ${result.error} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/stories/useStoriesData.ts | 97 | [stories] تعذر جلب القصص: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/stories/useStoriesData.ts | 98 | تعذر تحميل القصص من قاعدة البيانات: ${result.error} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/stories/useStoriesData.ts | 102 | [stories] تعذر تحميل ملفات أصحاب القصص: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/stories/useStoriesData.ts | 164 | [stories] تعذر تحميل ملف صاحب الأرشيف: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/stories/useStoriesData.ts | 169 | [stories] تعذر تحميل الأرشيف: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/stories/useStoriesData.ts | 171 | تعذر تحميل أرشيف القصص | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoriesData.ts | 172 | تعذر تحميل الأرشيف: ${message} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/stories/useStoriesData.ts | 330 | تعذر تحميل قصص هذا الحساب | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoriesData.ts | 358 | [stories] تعذر تحميل قصص الملف الشخصي: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/stories/useStoriesData.ts | 359 | تعذر تحميل القصص من قاعدة البيانات: ${error.message} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/stories/useStoriesData.ts | 367 | لا توجد قصص متاحة لهذا الحساب | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoriesData.ts | 373 | هذه القصة لم تعد متاحة | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoriesData.ts | 387 | [stories] تعذر تحميل ملف صاحب القصة: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/stories/useStoriesData.ts | 401 | [stories] فشل طلب قصص الملف الشخصي: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/stories/useStoriesData.ts | 402 | تعذر تحميل القصص. تحقق من الاتصال ثم أعد المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryCreationActions.ts | 123 | [stories] نُشرت القصة بلا الصوت — طبّق ترحيل أعمدة صوت القصص على قاعدة البيانات | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/stories/useStoryCreationActions.ts | 208 | قصة جديدة بانتظارك | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryCreationActions.ts | 215 | [story:${storyId}] ${STORY_MENTION_CONTENT_MARKER} تمت الإشارة إليك بواسطة ${authorName} في قصته. | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/stories/useStoryCreationActions.ts | 247 | [stories] تعذر إنشاء صورة مصغرة للفيديو: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/stories/useStoryCreationActions.ts | 258 | [stories] تعذر حفظ الصورة المصغرة للستوري: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/stories/useStoryCreationActions.ts | 303 | لم تُرجع قاعدة البيانات معرّف القصة المنشورة. | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryCreationActions.ts | 329 | فشل نشر القصة (من كود النشر) | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryCreationActions.ts | 332 | تعذر نشر القصة. | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryCreationActions.ts | 417 | تم نشر القصة بنجاح | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryCreationActions.ts | 425 | فشل نشر القصة (من كود النشر) | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryCreationActions.ts | 428 | حدّث قاعدة البيانات بتشغيل ترحيل القصص ثم أعد المحاولة | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryCreationActions.ts | 430 | رفضت صلاحيات قاعدة البيانات نشر القصة. تأكد من تطبيق تحديث الخصوصية والقصص. | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryCreationActions.ts | 432 | تعذر نشر القصة: ${details} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/stories/useStoryCreationActions.ts | 432 | تعذر نشر القصة، حاول مرة أخرى | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryCreationActions.ts | 494 | لم تُرجع قاعدة البيانات معرّف القصة المنشورة. | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryCreationActions.ts | 514 | [stories] تعذر تحديث القصص بعد النشر: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/stories/useStoryCreationActions.ts | 517 | [text story publish] تعذر حفظ القصة: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/stories/useStoryCreationActions.ts | 527 | فشل نشر القصة (من كود النشر) | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryCreationActions.ts | 530 | قاعدة البيانات لا تحتوي على إجراء نشر القصص المطلوب. طبّق آخر ترحيلات القصص في Supabase ثم أعد المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryCreationActions.ts | 532 | رفضت صلاحيات قاعدة البيانات نشر القصة. تحقّق من ترحيلات صلاحيات القصص في Supabase. | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryCreationActions.ts | 534 | تعذر نشر القصة: ${details} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/stories/useStoryCreationActions.ts | 534 | تعذر نشر القصة، تحقق من الاتصال ثم أعد المحاولة | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryViewerActions.ts | 143 | [story views] تعذر تحديث قائمة المشاهدين: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/stories/useStoryViewerActions.ts | 184 | [story views] تعذر تحميل قائمة المشاهدين: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/stories/useStoryViewerActions.ts | 194 | StoryViewersSheet (المشاهدات والإعجابات) | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryViewerActions.ts | 197 | فشل تحميل قائمة المشاهدين | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryViewerActions.ts | 204 | تعذر تحميل المشاهدين والإعجابات الفعلية. تحقق من ترحيل بيانات مشاهدي الستوري. | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryViewerActions.ts | 223 | [story viewer] تعذرت متابعة تشغيل الفيديو بعد إغلاق المشاهدات: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/stories/useStoryViewerActions.ts | 250 | سبق أن أبلغت عن هذا الحساب. | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryViewerActions.ts | 253 | تم إرسال البلاغ لمراجعة الحساب. | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryViewerActions.ts | 256 | [story views] تعذر إرسال بلاغ الحساب: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/stories/useStoryViewerActions.ts | 257 | تعذر إرسال البلاغ. تأكد من تطبيق تحديث إجراءات مشاهدي الستوري. | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryViewerActions.ts | 269 | تعذر تحديد الستوري للإبلاغ عنها. | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryViewerActions.ts | 274 | تعذر إرسال البلاغ لعدم توفر الاتصال بقاعدة البيانات. | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryViewerActions.ts | 278 | ما سبب الإبلاغ عن هذه الستوري؟ | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryViewerActions.ts | 283 | اكتب سبباً للإبلاغ عن الستوري. | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryViewerActions.ts | 287 | يجب ألا يتجاوز سبب البلاغ 1000 حرف. | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryViewerActions.ts | 300 | سبق أن أبلغت عن هذه الستوري. | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryViewerActions.ts | 305 | تم إرسال البلاغ لمراجعته. | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryViewerActions.ts | 307 | [story report] تعذر إرسال البلاغ: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/stories/useStoryViewerActions.ts | 310 | جدول بلاغات القصص غير مهيأ. طبّق migration 20261117000000_story_reports.sql على Supabase. | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryViewerActions.ts | 312 | تعذر إرسال البلاغ بسبب صلاحيات قاعدة البيانات. | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryViewerActions.ts | 314 | تعذر إرسال البلاغ. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryViewerActions.ts | 322 | هل تريد حظر ${name}؟ سيُمنع من مشاهدة قصصك والتواصل معك. | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/stories/useStoryViewerActions.ts | 332 | تم حظر الحساب ومنع التواصل وإزالة المتابعة والأصدقاء المقربين المتبادلة. | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryViewerActions.ts | 334 | [story views] تعذر حظر الحساب: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/stories/useStoryViewerActions.ts | 335 | تعذر حظر الحساب. تحقق من تطبيق تحديث إجراءات مشاهدي الستوري. | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryViewerActions.ts | 344 | إخفاء قصصك المستقبلية عن ${name}؟ لن تُحذف مشاهداته السابقة. | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| components/stories/useStoryViewerActions.ts | 350 | تم حفظ إخفاء قصصك المستقبلية عن هذا الحساب. لم تُحذف مشاهداته السابقة. | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryViewerActions.ts | 352 | [story views] تعذر إخفاء القصص عن الحساب: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/stories/useStoryViewerActions.ts | 353 | تعذر حفظ إعداد الإخفاء. تحقق من تطبيق تحديث إجراءات مشاهدي الستوري. | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryViewerActions.ts | 374 | تم إلغاء المتابعة | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryViewerActions.ts | 388 | تم إلغاء طلب المتابعة | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryViewerActions.ts | 401 | سبق إرسال طلب المتابعة | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryViewerActions.ts | 401 | تم إرسال طلب المتابعة | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryViewerActions.ts | 413 | الحساب متابَع بالفعل | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryViewerActions.ts | 413 | تمت متابعة الحساب | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryViewerActions.ts | 415 | [story views] تعذر تحديث المتابعة: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/stories/useStoryViewerActions.ts | 416 | تعذر تحديث حالة المتابعة. تحقق من الاتصال والصلاحيات. | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryViewerActions.ts | 436 | تم إلغاء الإعجاب | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryViewerActions.ts | 458 | [story views] تعذر تسجيل مشاهدة المعجب: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/stories/useStoryViewerActions.ts | 461 | [story views] تعذر تسجيل مشاهدة المعجب: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/stories/useStoryViewerActions.ts | 464 | تم الإعجاب بالستوري | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryViewerActions.ts | 466 | [story likes] تعذر حفظ الإعجاب: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/stories/useStoryViewerActions.ts | 467 | تعذر حفظ الإعجاب. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| components/stories/useStoryViewerActions.ts | 521 | [story replies] تعذر إرسال الرد في الرسائل الخاصة: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/stories/useStoryViewerData.ts | 62 | [story views] تعذر تحميل ملفات المشاهدين والأعجاب: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/stories/useStoryViewerData.ts | 85 | [story views] تعذر تحميل حالات المتابعة: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/stories/useStoryViewerData.ts | 90 | [story views] تعذر تحميل طلبات المتابعة: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/story/StoryCreatorModesBar.tsx | 20 | اختيار وسائط من المعرض | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryCreatorModesBar.tsx | 28 | أنواع إنشاء المحتوى | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryErrorDiagnosticPanel.tsx | 168 | فحص الخادم فشل: ${check.error} | — | stories | ديناميكي (template) | الملف غير محوَّل |  |
| components/story/StoryErrorDiagnosticPanel.tsx | 177 | الخادم حيّ ويحتوي المسارات الجديدة (HTTP ${upload.status}) — إصدار الخادم: ${upload.serverBuildVersion}${knownBuild === upload.serverBuildVe | — | stories | ديناميكي (template) | الملف غير محوَّل |  |
| components/story/StoryErrorDiagnosticPanel.tsx | 182 | نقطة التوقيع حيّة (HTTP 401 يطالب بالمصادقة) لكن نقطة الرفع الاحتياطي أعادت HTTP ${upload?.status ?? '?'} — الخادم يعمل ببناء قديم، أعد التش | — | stories | ديناميكي (template) | الملف غير محوَّل |  |
| components/story/StoryErrorDiagnosticPanel.tsx | 185 | HTTP 404 من نقطة الرفع الاحتياطي — الخادم يعمل ببناء قديم عالق لا يحتوي المسار. أعد التشغيل (Run) ثم أعد الفحص. | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryErrorDiagnosticPanel.tsx | 188 | HTTP ${upload.status} من نقطة الرفع الاحتياطي — الخادم غير مستجيب حالياً؛ غالباً إعادة التشغيل ما زالت تجري (pnpm install + build) أو العملي | — | stories | ديناميكي (template) | الملف غير محوَّل |  |
| components/story/StoryErrorDiagnosticPanel.tsx | 191 | لا استجابة من الخادم على 8080 — عملية الخادم متوقفة. شغّل التطبيق (Run) ثم أعد الفحص. | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryErrorDiagnosticPanel.tsx | 193 | حالة غير معروفة: رفع=${upload ?  | — | stories | ديناميكي (template) | الملف غير محوَّل |  |
| components/story/StoryErrorDiagnosticPanel.tsx | 193 |  : '—'} توقيع=${auth ?  | — | stories | ديناميكي (template) | الملف غير محوَّل |  |
| components/story/StoryErrorDiagnosticPanel.tsx | 238 | تقرير تشخيص نشر القصص — كامل | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryErrorDiagnosticPanel.tsx | 239 | ختم الواجهة: ${mediaDiagnostics.MEDIA_DIAGNOSTICS_BUILD_STAMP} | — | stories | ديناميكي (template) | الملف غير محوَّل |  |
| components/story/StoryErrorDiagnosticPanel.tsx | 240 | إصدار الخادم (آخر مُلاحَظ): ${mediaDiagnostics.getLastKnownServerBuildVersion?.() \|\| 'غير معروف'} | — | stories | ديناميكي (template) | الملف غير محوَّل |  |
| components/story/StoryErrorDiagnosticPanel.tsx | 241 | إصدار الخادم (من الفحص الحي): ${serverVersionLive} | — | stories | ديناميكي (template) | الملف غير محوَّل |  |
| components/story/StoryErrorDiagnosticPanel.tsx | 243 | فحص حي: ${describeServerCheck(serverCheck)?.text \|\| ''} | — | stories | ديناميكي (template) | الملف غير محوَّل |  |
| components/story/StoryErrorDiagnosticPanel.tsx | 245 |  نقطة الرفع الاحتياطي: HTTP ${serverCheck.uploadCheck.status} → ${serverCheck.uploadCheck.bodyPreview} | — | stories | ديناميكي (template) | الملف غير محوَّل |  |
| components/story/StoryErrorDiagnosticPanel.tsx | 248 |  نقطة التوقيع: HTTP ${serverCheck.authCheck.status} → ${serverCheck.authCheck.bodyPreview} | — | stories | ديناميكي (template) | الملف غير محوَّل |  |
| components/story/StoryErrorDiagnosticPanel.tsx | 253 | --- آخر فشل --- | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryErrorDiagnosticPanel.tsx | 256 | لا يوجد حدث فشل مسجل بعد. | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryErrorDiagnosticPanel.tsx | 270 | تشخيص | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryErrorDiagnosticPanel.tsx | 272 | تشخيص | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/story/StoryErrorDiagnosticPanel.tsx | 285 | إغلاق | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryErrorDiagnosticPanel.tsx | 293 | غير معروف | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryErrorDiagnosticPanel.tsx | 303 | ؟ | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryErrorDiagnosticPanel.tsx | 320 | جارٍ الفحص… | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryErrorDiagnosticPanel.tsx | 320 | فحص الخادم الآن | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryErrorDiagnosticPanel.tsx | 323 | تم النسخ ✓ | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryErrorDiagnosticPanel.tsx | 323 | نسخ تفاصيل الخطأ بالكامل | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryHeader.tsx | 71 | صاحب القصة الأصلية | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryHeader.tsx | 95 | ملف ${displayName(currentStory.author) \|\| 'ناشر القصة'} | — | stories | ديناميكي (template) | الملف غير محوَّل |  |
| components/story/StoryHeader.tsx | 117 | {/* الصورة المصغّرة: 42% من الرئيسية، أسفل-يسار، بإطار وخلفية داكنة */} | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/story/StoryHeader.tsx | 137 | ملف ${originalAuthorName} | — | stories | ديناميكي (template) | الملف غير محوَّل |  |
| components/story/StoryHeader.tsx | 156 | ملف ${displayName(currentStory.author) \|\| 'ناشر القصة'} | — | stories | ديناميكي (template) | الملف غير محوَّل |  |
| components/story/StoryHeader.tsx | 162 | {/* اسم الناشر واسم المستخدم في عمود واحد بجانب الصورة */} | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/story/StoryHeader.tsx | 173 | أصدقاء مقربون | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/story/StoryHeader.tsx | 191 | خيارات الستوري | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryHeader.tsx | 200 | إغلاق الستوري | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryHeader.tsx | 207 | {/* @username صاحب القصة الأصلية — نص صغير واضح أسفل صف معلومات الناشر، | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/story/StoryHeader.tsx | 208 | بلا أيقونة ريبوست وبلا رابط (الصورة المصغّرة وحدها تفتح ملفه). */} | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/story/StoryHeader.tsx | 234 | إبلاغ عن الستوري | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/story/StoryMediaStage.tsx | 43 | [story video] تعذر تشغيل الفيديو: | — | stories | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/story/StoryMediaStage.tsx | 172 | [story video] تعذر تحميل فيديو القصة: | — | stories | ثابت | الملف غير محوَّل | سجل تقني (console) |
| components/story/StoryMediaStage.tsx | 193 | [story image] تعذر تحميل صورة القصة: | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryReplyControls.tsx | 123 | إعادة نشر القصة | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryReplyControls.tsx | 135 | عرض مشاهدات الستوري | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryReplyControls.tsx | 136 | عرض المشاهدات | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryReplyControls.tsx | 174 | إلغاء الإعجاب بالستوري | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryReplyControls.tsx | 174 | الإعجاب بالستوري | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryReplyControls.tsx | 201 | إرسال الرد | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryReplyControls.tsx | 216 | رد على الستوري... | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryReplyControls.tsx | 217 | اكتب رداً على الستوري | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryViewersPanel.tsx | 94 | إغلاق قائمة المشاهدات | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryViewersPanel.tsx | 107 | مشاهدات الستوري | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryViewersPanel.tsx | 114 | ${storyViewsCount} مشاهدة | — | stories | ديناميكي (template) | الملف غير محوَّل |  |
| components/story/StoryViewersPanel.tsx | 117 | ${storyViewers.filter(item => item.is_liked).length} إعجاب | — | stories | ديناميكي (template) | الملف غير محوَّل |  |
| components/story/StoryViewersPanel.tsx | 123 | إغلاق | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryViewersPanel.tsx | 132 | جارٍ تحميل المشاهدات | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryViewersPanel.tsx | 151 | تشخيص الخطأ | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/story/StoryViewersPanel.tsx | 164 | {/* الهوية: الصورة والاسم واليوزر مجموعة واحدة متماسكة */} | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/story/StoryViewersPanel.tsx | 170 | اسم المستخدم غير متاح | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryViewersPanel.tsx | 178 | {/* الوقت ومؤشر الإعجاب وزر الخيارات في الجهة المقابلة بجواره */} | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/story/StoryViewersPanel.tsx | 185 | أعجب بالقصة ${formatDate(item.liked_at \|\| item.viewed_at)} | — | stories | ديناميكي (template) | الملف غير محوَّل |  |
| components/story/StoryViewersPanel.tsx | 189 | أعجب بالستوري | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryViewersPanel.tsx | 195 | خيارات ${cleanUsername(item.viewer?.username) \|\| 'المشاهد'} | — | stories | ديناميكي (template) | الملف غير محوَّل |  |
| components/story/StoryViewersPanel.tsx | 215 | إلغاء المتابعة | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryViewersPanel.tsx | 217 | إلغاء طلب المتابعة | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryViewersPanel.tsx | 219 | طلب متابعة | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryViewersPanel.tsx | 220 | متابعة | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/StoryViewersPanel.tsx | 257 | سبب الإبلاغ | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/story/StoryViewersPanel.tsx | 272 | تفاصيل إضافية (اختياري) | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/story/StoryViewersPanel.tsx | 283 | إلغاء | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/story/StoryViewersPanel.tsx | 286 | إرسال البلاغ | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/TextOnlyStoryCanvas.tsx | 122 | أسود ملكي | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/TextOnlyStoryCanvas.tsx | 123 | بنفسجي ووردي | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/TextOnlyStoryCanvas.tsx | 124 | أزرق ليلي | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/TextOnlyStoryCanvas.tsx | 125 | غروب | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/TextOnlyStoryCanvas.tsx | 126 | وردي | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/TextOnlyStoryCanvas.tsx | 127 | أخضر | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/TextOnlyStoryCanvas.tsx | 128 | أسود | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/TextOnlyStoryCanvas.tsx | 129 | أبيض | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/TextOnlyStoryCanvas.tsx | 130 | بنفسجي | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/TextOnlyStoryCanvas.tsx | 254 | إنشاء قصة نصية | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/TextOnlyStoryCanvas.tsx | 345 | لوحة الرسم على خلفية القصة | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/TextOnlyStoryCanvas.tsx | 371 | {/* الشريط العلوي — يُخفى تماماً أثناء فتح منتقي الإشارة */} | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/story/TextOnlyStoryCanvas.tsx | 382 | إغلاق معاينة القصة | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/TextOnlyStoryCanvas.tsx | 390 | {/* زر تغيير الخلفية — يُخفى مع لوحته أثناء فتح منتقي الإشارة */} | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/story/TextOnlyStoryCanvas.tsx | 395 | تغيير خلفية لوحة القصة | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/TextOnlyStoryCanvas.tsx | 427 | اختيار لون خلفية مخصص | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/TextOnlyStoryCanvas.tsx | 507 | {/* أزرار النشر — تُخفى أثناء فتح منتقي الإشارة */} | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| components/story/TextOnlyStoryCanvas.tsx | 521 | جارٍ النشر... | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/TextOnlyStoryCanvas.tsx | 521 | قصتك | — | stories | ثابت | الملف غير محوَّل |  |
| components/story/TextOnlyStoryCanvas.tsx | 530 | الأصدقاء المقربون | — | stories | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/AdminPanel.tsx | 22 | جارٍ التحقق من صلاحية الإدارة… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/AdminPanel.tsx | 34 | لوحة الإدارة للحسابات الإدارية المعتمدة وللحسابات المسجّلة التي مُنحت صلاحية إدارية | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/AdminPanel.tsx | 35 | فعلية واحدة على الأقل. لا يدخلها الحساب المالي ولا الحساب الرسمي ولا أي حساب بلا | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/AdminPanel.tsx | 36 | صلاحية. الصلاحية تُتحقق في الخادم (`aani_admin_actor`)، ولا تُستنتج من الواجهة. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/SuspensionScreen.tsx | 33 | تم استلام طلب المراجعة. سنُعلمك بالنتيجة فور الانتهاء. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/SuspensionScreen.tsx | 34 | تعذّر إرسال الطلب. حاول مجدداً. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 73 | غير متاح | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 77 | الكل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 78 | موثّق | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 79 | غير موثّق | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 80 | موقوف إدارياً | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 81 | موقوف ذاتياً | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 86 | الأحدث | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 87 | الأقدم | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 88 | الاسم | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 277 | تم تسجيل التعطيل وتُسجّل العملية في سجل التدقيق. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 298 | أُلغي توثيق الحساب، والعملية مسجّلة في سجل التدقيق. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 299 | وُثّق الحساب، والعملية مسجّلة في سجل التدقيق. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 333 | مُنح وسام الوردة، والعملية مسجّلة في سجل التدقيق. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 334 | سُحب وسام الوردة، والعملية مسجّلة في سجل التدقيق. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 362 | لا يوجد تعطيل فعّال على هذا الحساب. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 364 | أُلغي تعطيل الحساب وتُسجّل العملية في سجل التدقيق. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 384 | نُفّذ الحذف الإداري على الخادم، والعملية مسجّلة في سجل التدقيق. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 399 | تم إلغاء التعطيل وتُسجّل العملية في سجل التدقيق. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 415 | بحث بالاسم أو اسم المستخدم أو البريد | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 416 | بحث الحسابات | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 419 | تصفية الحسابات | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 433 | ترتيب الحسابات | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 453 | ${new Intl.NumberFormat('ar').format(data.total)} حساب | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 453 | جارٍ عدّ الحسابات… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 457 | تحديث | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 462 | جارٍ تحميل الحسابات… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 510 | أُنشئ في {formatAdminDate(row.created_at)} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 519 | خيارات ${displayName(row.full_name, row.username)} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 535 | التفاصيل لا تعرض كلمة مرور ولا رمز جلسة، وكل عرض لبيانات حساسة يُسجَّل في سجل التدقيق من | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 536 | الخادم. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 539 | {/* قائمة ⋯ لكل حساب */} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 550 | خيارات الحساب | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 591 | {/* نافذة التعطيل */} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 596 | تعطيل ${displayName(suspendFor.full_name, suspendFor.username)} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 600 | تعطيل ${displayName(suspendFor.full_name, suspendFor.username)} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 602 | تعطيل حساب | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 606 | الحسابات المحمية (المالية والإدارية والرسمية) لا تُعطَّل: يرفض الخادم ذلك. لا يمكن تعطيل | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 607 | حسابك الحالي. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 609 | السبب (اختياري) | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 610 | سبب التعطيل (اختياري) | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 612 | المدة (اختيارية) | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 616 | بلا تاريخ = تعطيل دائم حتى إلغائه يدوياً أو قبول طعن. وبلا سبب يُسجَّل «قرار إداري» في | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 617 | سجل التدقيق. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 620 | تأكيد التعطيل | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 625 | {/* توثيق / إلغاء توثيق: تأكيد صغير بلا سبب مكتوب */} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 630 | هل تريد إلغاء توثيق هذا الحساب؟ | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 631 | هل تريد توثيق هذا الحساب؟ | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 633 | تأكيد إلغاء التوثيق | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 633 | تأكيد التوثيق | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 640 | {/* إلغاء التعطيل: تأكيد صغير بلا سبب مكتوب، ومعرّف التعطيل من الخادم */} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 643 | هل تريد إلغاء تعطيل هذا الحساب؟ | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 644 | تأكيد إلغاء التعطيل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 651 | {/* وسام الوردة: تأكيد صغير بلا سبب مكتوب (القرار الإداري الافتراضي في الخدمة) */} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 656 | هل تريد سحب وسام الوردة من هذا الحساب؟ | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 657 | هل تريد منح وسام الوردة لهذا الحساب؟ | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 659 | تأكيد سحب الوردة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 659 | تأكيد منح الوردة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 666 | {/* حذف نهائي */} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 671 | حذف ${displayName(deleteFor.full_name, deleteFor.username)} نهائياً | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 675 | حذف ${displayName(deleteFor.full_name, deleteFor.username)} نهائياً | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 677 | حذف الحساب نهائياً | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 681 | لا يمكن التراجع. يُخفى الحساب وتُزال بياناته الشخصية ووسائطه وتُعطّل الكتابة نهائياً، وتبقى | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 682 | السجلات المالية وسجل التدقيق. الحسابات الإدارية والمالية والرسمية محمية ولا تُحذف. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 684 | عبارة التأكيد (${ADMIN_DELETE_CONFIRMATION_PHRASE}) | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 692 | السبب (يُسجَّل في التدقيق) | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 693 | سبب الحذف | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 700 | تأكيد الحذف النهائي | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 705 | {/* تفاصيل المستخدم */} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 728 | بيانات المستخدم | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 731 | جارٍ قراءة البيانات المسموحة… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 762 | الأساسية | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 763 | الاسم الكامل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 764 | اسم المستخدم | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 765 | البريد | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 766 | الهاتف | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 767 | تاريخ الميلاد | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 768 | تاريخ الإنشاء | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 771 | الموقع والشبكة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 772 | الدولة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 773 | المدينة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 774 | الموقع التقريبي | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 775 | عناوين IP المسجلة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 777 | آخر اتصال | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 782 | الجهاز | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 783 | حالة التوثيق | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 783 | موثّق | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 783 | غير موثّق | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 785 | الأجهزة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 785 | لا أجهزة مسجّلة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 790 | جهاز ${index + 1} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 794 | معرّف: ${device.installation_id} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 794 | معرّف الجهاز غير متاح | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 795 | آخر ظهور: ${formatAdminDate(device.last_seen_at)} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 796 | ملغى | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 796 | نشط | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 803 | وسام الوردة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 805 | الحالة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 808 | جارٍ التحقق من الخادم… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 810 | مملوك | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 811 | غير مملوك | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 816 | الموضع | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 817 | value={`${Math.round(roseBadge.x)}% / ${Math.round(roseBadge.y)}%${roseBadge.scale !== null ? ` — الحجم ${roseBadge.scale.toFixed(2)}` : ''} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 820 | ملاحظة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 830 | سحب الوردة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 830 | منح وردة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 833 | المنح والسحب إجراءان خادميان بصلاحية admin.users.manage، ويُسجَّلان في سجل | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 834 | التدقيق. حالة الوسام لا تُعدَّل من الواجهة مباشرة، وصاحب الحساب يحدّد الموضع | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 835 | والحجم وحده. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 839 | حالة التعطيل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 842 | الحالة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 842 | تعطيل فعّال | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 842 | تعطيل فعّال | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 843 | السبب | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 844 | المدة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 845 | بدأ في | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 849 | الحالة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 849 | انتهت مدة التعطيل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 851 | الحالة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 851 | لا تعطيل فعّال | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 857 | سبب إعادة التفعيل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 858 | سبب إعادة التفعيل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 861 | إعادة تفعيل الحساب | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 868 | لا تُعرض كلمة مرور ولا رمز جلسة ولا مفتاح جهاز. الإجراءات المتاحة في هذه النافذة | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AccountsSection.tsx | 869 | خادمية ومسجّلة. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AdsSection.tsx | 25 | إعلانات الواجهة الرئيسية | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AdsSection.tsx | 26 | إعلانات الريلز (Reels) | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AdsSection.tsx | 27 | إعلانات القصة (Stories) | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AdsSection.tsx | 103 | غير متاح | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AdsSection.tsx | 106 | جارٍ القراءة… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AdsSection.tsx | 106 | إعادة القراءة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AdsSection.tsx | 110 | جارٍ قراءة إعدادات الإعلانات من الخادم… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AdsSection.tsx | 119 | تشغيل الإعلانات العامة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AdsSection.tsx | 141 | تشغيل إعلانات ${title} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AdsSection.tsx | 149 | أقصى عدد إعلانات لكل مستخدم يومياً (من 0 إلى 50) | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AdsSection.tsx | 167 | إدراج إعلان بعد عدد العناصر (من 1 إلى 50) | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AdsSection.tsx | 185 | أقل فاصل بين إعلانين بالعناصر (من 1 إلى 50) | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AdsSection.tsx | 206 | جارٍ الحفظ… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AdsSection.tsx | 206 | حفظ إعدادات الإعلانات | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealImageViewer.tsx | 54 | عرض الصورة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealImageViewer.tsx | 65 | تصغير الصورة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealImageViewer.tsx | 75 | تكبير الصورة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealImageViewer.tsx | 85 | إغلاق الصورة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealImageViewer.tsx | 92 | {/* النقر على المسرح (خارج الصورة) يغلق العارض. */} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealImageViewer.tsx | 105 | مرفق الطعن | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 184 | تم حفظ الرد في محادثة الطعن وسُجّل في التدقيق. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 204 | تم قبول الطعن وإلغاء التعطيل (قرار خادمي مسجّل). | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 205 | تم رفض الطعن (قرار خادمي مسجّل). | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 225 | بحث باسم المستخدم أو الاسم الكامل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 226 | بحث الطعون | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 232 | ${new Intl.NumberFormat('ar').format(data.total)} طعن — المفتوح في هذه الصفحة ${new Intl.NumberFormat('ar').format(openAppealCount)} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 233 | جارٍ عدّ الطعون… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 237 | تحديث | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 242 | جارٍ تحميل الطعون… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 290 | غير مسجّل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 299 | أُرسل في {formatAdminDate(row.created_at)} —{' '} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 300 | {new Intl.NumberFormat('ar').format(row.message_count)} رسالة | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 325 | محادثة الطعن | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 328 | جارٍ قراءة المحادثة من الخادم… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 355 | صاحب الطعن — {formatAdminDate(conversation.appeal.createdAt)} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 359 | {/* مرفقات الطعن تحت شرح الطعن (السبب والملاحظات) مباشرة، لا أعلى | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 360 | المحادثة: الصورة تُفتح داخل التطبيق بنافذة كبيرة، والمستند | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 361 | بعرض تمرير بتوقيع قصير. لا رابط عام ولا مسار تخزين معروض. */} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 383 | جارٍ تجهيز العرض… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 399 | مسؤول | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 415 | رد المسؤول على الطعن | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 416 | رد المسؤول | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 424 | إرسال الرد وحفظه | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 429 | ملاحظة القرار (إلزامية للرفض) | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 430 | ملاحظة القرار | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 436 | الطعن محسوم ({appealStatusLabel(conversation.appeal.status)}): لا يُقبل قرار جديد. القرار | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 437 | محفوظ في قاعدة البيانات مع وقته وهوية المسؤول. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 443 | {/* أزرار القرار في نهاية محتوى مراجعة الطعن: واضحة وثابتة أدنى | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 444 | المحادثة، لا أعلى النافذة. الرفض يبقى مشروطاً بملاحظة مكتوبة، | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 445 | والقرار يُتحقق من نجاحه من الخادم ثم يُعاد الجلب. */} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 454 | قبول وفك الحظر | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 463 | رفض الطعن | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 469 | الطعن يخص تعطيلاً واحداً. القبول يعيد التفعيل من الخادم، والرفض يُبقي التعطيل. كل قرار | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 470 | يُسجّل في سجل التدقيق مع هوية المسؤول ووقت القرار. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 476 | {/* عرض صورة المرفق: نافذة داخل التطبيق (بوابة إلى body) فوق نافذة | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AppealsSection.tsx | 477 | الطعن، بلا تبويب جديد. تُغلق بزرها أو Escape أو النقر خارج الصورة. */} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AuditSection.tsx | 40 | بدون اسم | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AuditSection.tsx | 42 | معرّف ${row.target_id.slice(0, 8)} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AuditSection.tsx | 42 | بلا هدف | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AuditSection.tsx | 90 | بحث في الفعل أو السبب أو اسم المنفّذ أو الهدف | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AuditSection.tsx | 91 | بحث سجلات التدقيق | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AuditSection.tsx | 98 | فلاتر سجل التدقيق | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AuditSection.tsx | 103 | ${new Intl.NumberFormat('ar').format(data.total)} سجل | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AuditSection.tsx | 103 | جارٍ تحميل السجل… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AuditSection.tsx | 107 | تحديث | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AuditSection.tsx | 113 | لا تملك صلاحية قراءة السجل ({permission?.label ?? 'admin.audit.read'}). | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AuditSection.tsx | 118 | جارٍ تحميل السجل… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AuditSection.tsx | 173 | غير مسجّل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AuditSection.tsx | 176 | الفعل الخام: {row.action} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/AuditSection.tsx | 177 |  — إجراء حساس | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AuditSection.tsx | 181 | غير محدد | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/AuditSection.tsx | 198 | السجل للقراءة فقط: لا تعديل ولا حذف من الواجهة، وكل فتح لبيانات حساسة يُضيف سجلاً جديداً. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ConsoleShell.tsx | 81 | عدد الحسابات | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ConsoleShell.tsx | 83 | طعون مفتوحة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ConsoleShell.tsx | 85 | ترويج نشط | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ConsoleShell.tsx | 87 | بلاغات معلّقة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ConsoleShell.tsx | 89 | حسابات مرتبطة ببلاغات | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ConsoleShell.tsx | 91 | لا عدّاد | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ConsoleShell.tsx | 93 | سجلات التدقيق | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ConsoleShell.tsx | 95 | أجهزة نشطة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ConsoleShell.tsx | 97 | لا عدّاد | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ConsoleShell.tsx | 99 | لا عدّاد | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ConsoleShell.tsx | 101 | لا عدّاد | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ConsoleShell.tsx | 103 | عدد | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ConsoleShell.tsx | 206 | رجوع إلى أقسام الإدارة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ConsoleShell.tsx | 212 | قسم | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ConsoleShell.tsx | 216 | إغلاق لوحة الإدارة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ConsoleShell.tsx | 243 | غير محددة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ConsoleShell.tsx | 244 | ترفض بلا الصلاحية. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ConsoleShell.tsx | 260 | إغلاق لوحة الإدارة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ConsoleShell.tsx | 305 | جلستك الحالية: حساب إداري معتمد | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ConsoleShell.tsx | 306 | جلستك الحالية: حساب مُنح صلاحيات إدارية فردية | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ConsoleShell.tsx | 307 | — {new Intl.NumberFormat('ar').format(panel.actor.permissions.length)} صلاحية فعلية. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ConsoleShell.tsx | 312 | الأعداد من قاعدة البيانات، وكل إجراء يتحقق خادمياً ويُسجَّل في سجل التدقيق. ما لا مصدر له | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ConsoleShell.tsx | 313 | (التوثيق، الدولة، عنوان IP، مراجعة الرسائل، الحذف النهائي) يُعرض معطّلاً بسببه، والتفويض | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ConsoleShell.tsx | 314 | الفردي للصلاحيات مفعّل خادمياً منذ 20280102000000. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 52 | المنشورات | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 53 | سجل الترويج | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 140 | إلغاء الترويج | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 155 | تم تسجيل الترويج بمدة محددة وسُجّل في سجل التدقيق. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 167 | إلغاء الترويج | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 168 | تم إلغاء الترويج وسُجّل في سجل التدقيق. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 185 | بحث بنص المنشور أو صاحبه | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 186 | بحث المنشورات | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 193 | تبويب المحتوى والتوصية | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 200 | ${new Intl.NumberFormat('ar').format(posts.total)} منشور | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 200 | جارٍ تحميل المنشورات… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 204 | تحديث | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 209 | جارٍ تحميل المنشورات… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 243 | منشور بلا نص | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 251 | توصية: {promotionStateLabel(row.recommendation.state)} — الأولوية{' '} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 254 | المسؤول {displayName(row.recommendation.admin_full_name, row.recommendation.admin_username)} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 255 |  — السبب: ${row.recommendation.reason} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 265 | خيارات التوصية لـ${displayName(row.author_full_name, row.author_username)} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 281 | الترويج إشارة ترتيب محددة المدة فقط — لا زيادة مصطنعة في المشاهدات أو الإعجابات. يُختار | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 282 | المنشور من القائمة مباشرة، ويتحقق الخادم من الصلاحية والمدة. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 289 | ${new Intl.NumberFormat('ar').format(log.total)} سجل ترويج | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 289 | جارٍ تحميل السجل… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 293 | تحديث | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 298 | جارٍ تحميل السجل… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 310 | منشور ${row.post_id.slice(0, 8)} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 313 | المسؤول: {displayName(row.admin_full_name, row.admin_username)} — الأولوية{' '} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 317 | بدأ {formatAdminDate(row.created_at)} —{' '} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 320 | غير مسجّل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 322 | صاحب المنشور: {displayName(row.owner_full_name, row.owner_username)} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 350 | خيارات الترويج | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 359 | ترويج المنشور | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 367 | إلغاء الترويج | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 375 | ترويج منشور — ${displayName(promoteFor.author_full_name, promoteFor.author_username)} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 379 | ترويج منشور — ${displayName(promoteFor.author_full_name, promoteFor.author_username)} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 381 | ترويج منشور | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 385 | السبب | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 386 | سبب الترويج | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 388 | الأولوية (0..100) | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 391 | المدة بالساعات (إلزامية وموجبة) | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 405 | تنفيذ الترويج | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 414 | إلغاء الترويج — ${displayName(cancelFor.author_full_name, cancelFor.author_username)} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 418 | إلغاء الترويج — ${displayName(cancelFor.author_full_name, cancelFor.author_username)} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 420 | إلغاء الترويج | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 423 | السبب | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 424 | سبب الإلغاء | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ContentSection.tsx | 432 | تأكيد الإلغاء | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 25 | غير متاح | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 32 | قيد الانتظار ${new Intl.NumberFormat('ar').format(pending)} — قيد المعالجة ${new Intl.NumberFormat('ar').format(processing)} — مُرسل ${new I | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 67 | لم يُشغّل بعد | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 71 | جارٍ الفحص… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 71 | تشغيل فحص شامل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 75 | جارٍ قراءة حالة النظام من الخادم… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 84 | متصل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 111 | ${failed} إرسال فشل مسجّل | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 111 | لا فشل مسجّل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 112 | لا خطأ مسجّل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 115 | لا سجل بعد | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 116 | وقت الفحص من الخادم: {formatAdminDate(health.checkedAt)} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 124 | مفعّلة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 124 | معطّلة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 127 | مفعّل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 127 | معطّل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 130 | مفعّل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 130 | معطّل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 138 | فتح أداة فحص الإشعارات التفصيلية | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 142 | لا تُعرض هنا أي مفاتيح Firebase ولا أسرار الإرسال. نجاح الإدراج في قائمة الانتظار ليس نجاح | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 143 | إرسال: الحالة أعلاه من الجدول وحده. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 39 | نتيجة خادم غير صالحة. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 39 | تعذّر تحميل إعداد الرقم التأسيسي. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 43 | تعذّر تحميل إعداد الرقم التأسيسي. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 62 | تم تشغيل الرقم التأسيسي. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 62 | تم إيقاف الرقم التأسيسي. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 64 | نتيجة خادم غير صالحة. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 64 | تعذّر تغيير إعداد الرقم التأسيسي. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 67 | تعذّر تغيير إعداد الرقم التأسيسي. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 74 | جارٍ تحميل الإعداد… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 77 | تعذّر تحميل حالة الرقم التأسيسي: {error} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 85 | إعادة المحاولة | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 98 | تفعيل منح الأرقام التأسيسية | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 104 | مفعّل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 104 | مطفأ | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 105 | {new Intl.NumberFormat('ar').format(lastNumber)} — العداد الحالي:{' '} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 106 | {new Intl.NumberFormat('ar').format(lastNumber)}. إيقاف الميزة لا يصفر | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 107 | العداد ولا يغيّر الأرقام المخصصة، وتشغيلها يمنح الأرقام للحسابات الجديدة فقط. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 51 | محتوى مزعج | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 52 | تحرش أو إساءة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 53 | خطاب كراهية | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 54 | حساب مزيّف | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 55 | أخرى | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 114 | سبب المراجعة إلزامي قبل أي محتوى. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 146 | المبلّغ | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 147 | صاحب الرسالة المبلّغ عنها | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 154 | المراجعة مرتبطة ببلاغات الرسائل فقط: لا قائمة محادثات، ولا بحث بأسماء يفتح رسائل، ولا اختيار | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 155 | محادثة من دون بلاغ مؤهل. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 159 | مفعّلة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 159 | معطّلة (enabled = false) | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 165 | بحث باسم المبلّغ أو صاحب الرسالة المبلّغ عنها | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 166 | بحث بلاغات الرسائل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 172 | ${new Intl.NumberFormat('ar').format(data.total)} بلاغ رسالة | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 173 | جارٍ تحميل البلاغات… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 177 | تحديث | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 182 | جارٍ تحميل بلاغات الرسائل… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 248 |  — رسالة ${shortId(row.message_id)} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 248 |  — بلا رسالة مرجعية | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 251 | معلّق | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 251 | قيد المراجعة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 253 | فتح المراجعة | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 267 | مراجعة بلاغ رسالة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 279 | البلاغ | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 280 | رقم البلاغ | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 281 | الرسالة المرجعية | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 281 | غير متوفرة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 283 | المبلّغ | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 289 | صاحب الرسالة المبلّغ عنها | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 294 | نوع البلاغ | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 295 | التفاصيل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 296 | الحالة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 296 | معلّق | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 296 | قيد المراجعة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 297 | التاريخ | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 301 | السياق المحدود | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 302 | رقم البلاغ | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 303 | الرسالة المبلّغ عنها | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 304 | السبب المسجّل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 305 | تنتهي الجلسة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 307 | عدد الرسائل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 308 | ${new Intl.NumberFormat('ar').format(review.context.messages.length)} رسالة (25 كحد أقصى) | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 311 | السياق من المحادثة نفسها وبين الطرفين نفسهما فقط، بالترتيب الزمني. لا تُحفظ نسخة من | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 312 | الرسائل في المتصفح، والجلسة تُغلق عند الانتهاء أو انتهاء المنحة. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 321 | ${parties[message.sender_id] ?? 'طرف المحادثة'}${message.reported ? ' — الرسالة المبلّغ عنها' : ''} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 325 | طرف المحادثة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 326 |  — الرسالة المبلّغ عنها | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 340 | إغلاق جلسة المراجعة | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 344 | سبب المراجعة (إلزامي، يُسجَّل قبل عرض أي محتوى) | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 348 | سبب فتح مراجعة هذه الرسالة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 362 | فتح المراجعة وتسجيل الوصول | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 367 | لا أزرار لتصفح محادثات أخرى ولا لفتح رسائل من دون بلاغ. الرفض يُسجَّل في سجل المراجعة | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 368 | والتدقيق دون أي محتوى، ولا يمكن تجاوزه من الواجهة. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 35 | جديد | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 36 | قيد المراجعة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 37 | محلول | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 38 | مرفوض | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 43 | غير متاح | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 125 | قراءة بلاغات المشاكل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 126 | خادمية: دالتا الجلب والتفاصيل ترفضان بلا الصلاحية حتى عبر استدعاء API مباشرة. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 138 | ابحث في وصف المشكلة أو اسم صاحبها... | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 145 | جارٍ تحميل بلاغات المشاكل... | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 205 | {new Intl.NumberFormat('ar').format(total)} بلاغ مشكلة · الصفحة{' '} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 206 | {new Intl.NumberFormat('ar').format(page)} من{' '} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 212 | تفاصيل بلاغ المشكلة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 221 | البلاغ | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 222 | الوصف | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 223 | الحالة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 224 | تاريخ الإرسال | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 225 | معرّف البلاغ | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 228 | صاحب البلاغ | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 229 | الاسم | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 230 | معرّف الحساب | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 230 | غير متاح | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 233 | الصورة المرفقة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 235 | الصورة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 235 | أُرسل البلاغ دون صورة. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 237 | الصورة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 237 | جارٍ تجهيز رابط الصورة... | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 239 | الصورة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 241 | الصورة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 241 | رابط موقّع قصير (أدناه). | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 249 | صورة بلاغ المشكلة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 71 | قيد المراجعة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 72 | المحسومة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 79 | قُبل البلاغ وحُذف المحتوى الهدف وحده، والقرار محفوظ في التدقيق. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 80 | قُبل البلاغ وعُطّل الحساب الهدف عبر المسار المعتمد، والقرار محفوظ في التدقيق. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 81 | رُفض البلاغ بلا أي تغيير على المحتوى أو الحساب، والقرار محفوظ في التدقيق. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 86 | غير متاح | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 93 | مسجّل في البلاغ | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 94 | صاحب المحتوى (علاقة موثوقة) | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 95 | غير مُتحقَّق (المنشور المرتبط غير موجود) | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 96 | متعارض (لا يُخمَّن حساب بديل) | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 97 | غير متاح | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 210 | بحث بالسبب أو اسم المُبلِّغ أو الهدف | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 211 | بحث البلاغات | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 218 | حالة البلاغات | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 224 | ${new Intl.NumberFormat('ar').format(data.total)} بلاغ ${state === 'pending' ? 'قيد المراجعة' : 'محسوم'} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 225 | جارٍ تحميل البلاغات… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 229 | تحديث | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 235 | لا تملك صلاحية مراجعة البلاغات ({reportsPermission?.label ?? 'admin.reports.review'}). | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 240 | جارٍ تحميل البلاغات… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 273 | النوع: {reportKindLabel(row.kind)} — {reportSourceLabel(row.source)} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 314 | بلاغ ${reportKindLabel(selected.kind)} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 314 | بلاغ | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 322 | تفاصيل البلاغ | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 323 | المصدر | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 324 | النوع | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 325 | المعرّف الأصلي | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 326 | السبب | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 327 | التفاصيل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 327 | لا تفاصيل إضافية | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 328 | الحالة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 329 | التاريخ والوقت | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 331 | حُسم في | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 332 | لم يُحسم بعد | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 335 | القرار | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 336 | لا قرار بعد | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 340 | جارٍ تحميل تفاصيل البلاغ… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 343 | الأطراف | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 344 | المُبلِّغ | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 346 | الحساب الهدف | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 354 | مصدر الهدف | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 365 | ملف المُبلِّغ | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 371 | ملف الحساب الهدف | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 378 | معاينة المحتوى | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 381 | النوع | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 382 | النص | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 383 | التعليق | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 384 | الوسائط | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 386 | عدد الوسائط | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 389 | الوجهة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 392 | الرؤية | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 395 | اسم المستخدم | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 400 | المحتوى | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 404 | لا معاينة متاحة لهذا النوع من البلاغات | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 410 | {/* زر «عرض العنصر المبلّغ عنه»: يفتح العنصر الأصلي نفسه داخل التطبيق | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 411 | (منشور/ريل/ستوري/ملف شخصي/تعليق) بحسب نوعه، عبر حدث واحد يستمع | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 412 | إليه الشل. العنصر المحذوف/غير الموثوق لا يُفتح، وتعذّر العرض لا | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 413 | يمنع مراجعة البلاغ ولا قراره. */} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 433 | سجل القرارات | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 439 | منفّذ | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 439 | مرفوض | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 440 | بلا سبب | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 447 | السجل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 447 | لا قرار سابق مسجّل لهذا البلاغ | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 451 | الإسناد | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 453 | المسؤول المكلّف | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 455 | ${panel.actor.userId.slice(0, 8)} (جلستك الحالية) | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 455 | لا جلسة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 459 | يُسجَّل مع القرار | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 460 | هوية المنفّذ ووقت التنفيذ ونتيجته في الخادم | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 465 | سبب القرار (إلزامي، يُحفظ في التدقيق) | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 469 | سبب القبول أو التعطيل أو الرفض | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 476 | قرارات بلاغات التعليقات غير مدعومة في هذه الشاشة بعد: يبقى البلاغ معلّقاً ولا يتغيّر أي قرار ولا أي حساب. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 477 | البلاغ محسوم: لا قرار ثانٍ. القرار يُنفَّذ من الخادم مرة واحدة فقط للبلاغ المعلّق. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 483 | {/* أزرار القرار **أسفل النافذة** لا أعلاها: بعد التفاصيل والأطراف | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 484 | والمعاينة والسبب، فلا يُتخذ قرار قبل قراءة البلاغ. وكل قرار يُنفَّذ | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 485 | ويُسجَّل في الخادم وحده (حذف المحتوى الهدف، تعطيل الحساب الهدف، | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 486 | أو رفض بلا أثر)، ولا ينتقل البلاغ إلى «محسوم» قبل رد الخادم. */} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 495 | قبول البلاغ وحذف المحتوى الهدف | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 504 | قبول البلاغ وتعطيل الحساب الهدف (7 أيام) | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 513 | رفض البلاغ بلا أي أثر | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 519 | لا يُحذف إلا المحتوى الهدف نفسه ولا يُعطّل إلا الحساب الهدف عبر المسار المعتمد: | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ReportsSection.tsx | 520 | الحذف والتعطيل يحدثان في الخادم وحده، والنتيجة تُسجَّل في التدقيق. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 59 | تعديل صلاحيات فردية من لوحة الإدارة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 161 | تم منح الأنيميشن خادمياً وأُضيف السجل إلى التدقيق. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 162 | تم سحب الأنيميشن خادمياً وأُضيف السجل إلى التدقيق. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 164 | رفض الخادم العملية: ${response.error} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 168 | فشل تنفيذ العملية: ${error instanceof Error ? error.message : 'خطأ غير متوقع'} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 202 | لا تغيير لحفظه: الحالة المعروضة هي حالة الخادم. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 230 | رفض الخادم حفظ الصلاحيات: ${refusals.join(' — ')} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 231 | تم تحديث الصلاحيات خادمياً وأُضيف السجل إلى التدقيق. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 265 | بحث في كل الحسابات المسجّلة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 266 | بحث الحسابات المسجّلة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 273 | ${new Intl.NumberFormat('ar').format(data.total)} حساب مسجّل | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 274 | جارٍ تحميل الحسابات… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 278 | تحديث | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 283 | جارٍ تحميل الحسابات المسجّلة… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 286 | لا حسابات مطابقة. البحث يشمل كل الحسابات المسجّلة لا الإدارية وحدها. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 327 | {new Intl.NumberFormat('ar').format(account.permissions.length)} صلاحية فعلية | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 328 |  — حساب معتمد محمي | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 336 | أقسام صلاحيات ${displayAccountName(account.fullName, account.username, account.email)} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 354 | {/* قائمة الأقسام: كل أقسام الصلاحيات في النظام. */} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 366 | أقسام الصلاحيات | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 387 | استحقاق مستقل — لا يمنح أي صلاحية إدارية | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 393 | من {new Intl.NumberFormat('ar').format(section.permissions.length)} ممنوحة | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 394 |  — لا تُمنح من اللوحة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 408 | {/* صلاحيات قسم واحد: مربع اختيار مستقل لكل صلاحية. */} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 420 | الصلاحيات | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 438 | كل الأقسام | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 442 | {capabilityLabel(selected.capability)} — الصلاحيات المعروضة هي ما يحسبه الخادم | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 443 | (`_aani_admin_effective_permissions`). كل صلاحية مستقلة: منح واحدة لا يمسّ الأخرى. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 448 | هذا حساب معتمد محمي: لا تُمنح صلاحياته ولا تُسحب من اللوحة، ويرفض الخادم أي تعديل. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 455 | صلاحيات الخزينة محصورة في الحساب المالي المعتمد ولا تُمنح من اللوحة؛ تُعرض هنا لتغطية كل أقسام النظام فقط. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 456 | إدارة الأدوار لا تُفوَّض: يملكها الحساب الإداري المعتمد افتراضاً ولا تُمنح لغيره، وتُعرض هنا للتوضيح فقط. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 463 | استحقاق مستقل تماماً عن صلاحيات admin.*: جدول مستقل ودوال خادمية | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 464 | مستقلة. منحه لا يمنح الحساب أي صلاحية إدارية، وسحبه لا يمسّ أي صلاحية. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 468 | هذا حساب معتمد محمي: تُمنح استحقاقاته وتُسحب بالخادم وحده. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 476 | منح الأنيميشن | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 485 | جارٍ قراءة حالة الاستحقاق من الخادم… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 487 | الأنيميشن ممنوح لهذا الحساب. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 488 | الأنيميشن غير ممنوح: الواجهة الأصلية بلا حركة. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 516 | صلاحية من الكتالوج المعتمد. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 519 | ممنوحة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 519 | غير ممنوحة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/RolesSection.tsx | 527 | حفظ الصلاحيات | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 120 | لا يوجد رابط معاينة لهذا الصوت. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 138 | تعذّر تشغيل معاينة الصوت. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 148 | تعذّر تشغيل معاينة الصوت. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 154 | تعذّر تشغيل معاينة الصوت. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 183 | أدخل اسماً للصوت. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 187 | الاسم طويل جداً؛ الحد الأقصى ${ADMIN_SOUND_TITLE_MAX_LENGTH} حرفاً. | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 210 | تم تغيير اسم الصوت إلى «${savedTitle}». | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 236 | الصوت «${target.title}» محذوف مسبقاً، والقائمة محدّثة من الخادم. | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 237 | تم حذف الصوت «${target.title}» من المكتبة، وبقيت المنشورات والقصص المرتبطة. | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 246 | لا تملك صلاحية مكتبة الأصوات (admin.content.moderate). الحماية خادمية: دوال القائمة | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 247 | وتغيير الاسم والحذف ترفض بلا الصلاحية حتى عبر استدعاء API مباشرة. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 262 | ابحث بعنوان الصوت أو اسم صاحبه... | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 263 | بحث مكتبة الأصوات | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 267 | تحديث | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 271 | جارٍ تحميل مكتبة الأصوات... | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 285 | بدون صاحب | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 302 | صاحب الصوت: {owner} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 311 | إيقاف معاينة الصوت ${row.title} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 311 | معاينة الصوت ${row.title} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 322 | خيارات الصوت ${row.title} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 339 | {new Intl.NumberFormat('ar').format(total)} صوت · الصفحة {new Intl.NumberFormat('ar').format(page)} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 344 | خيارات الصوت | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 354 | عرض الملف الشخصي | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 362 | تغيير الاسم | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 370 | حذف الصوت | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 376 | تغيير اسم الصوت | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 381 | اسم الصوت الحالي | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 396 | الحد الأقصى {ADMIN_SOUND_TITLE_MAX_LENGTH} حرفاً. لا يتغيّر صاحب الصوت أو روابطه أو ملفاته. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 415 | جارٍ الحفظ… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 415 | حفظ الاسم | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 423 | إلغاء | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 430 | هل تريد حذف هذا الصوت من المكتبة؟ «${deleteFor.title}» لن تُحذف المنشورات أو القصص المرتبطة. | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 431 | حذف الصوت | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 443 | تعديل الاسم والحذف إداريان آمنان عبر الخادم: يتحققان من صلاحية المحتوى ويسجّلان سجل | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 444 | التدقيق، والحذف يمسح الربط من المنشورات والقصص دون حذفها ودون حذف ملفات الوسائط المشتركة. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 37 | اليوزرات | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 38 | إدارة اليوزرات المحجوزة والمميزة ومنحها للمستخدمين. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 78 | إجمالي الأسماء: ${data ? data.total : '—'} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 79 | الممنوحة: ${data ? data.granted : '—'} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 80 | المتاحة للمنح: ${data ? data.available : '—'} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 84 | تعذّر النسخ على هذا الجهاز. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 89 | تم نسخ ملخص القسم. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 91 | تعذّر النسخ على هذا الجهاز. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 109 | تم حجز اليوزر @${result.data.username} بنجاح. | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 113 | رفض الخادم: ${result.error} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 157 | أدخل اسم المستخدم الحالي للبحث. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 183 | تم منح اليوزر @${result.data.username} للحساب @${target}. | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 184 | اليوزر @${result.data.username} ممنوح للحساب @${target} بالفعل. | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 205 | نسخ الكود | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 223 | {/* العدّادات المستقلة للأسماء المميزة الـ36 (لا تخلط مع الحجوزات اليدوية). */} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 245 | {/* صندوق حجز يوزر جديد — أعلى قائمة الأسماء الـ36. */} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 249 | أضف يوزراً جديداً لحجزه ومنع المستخدمين من استخدامه مستقبلاً. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 261 | اسم المستخدم | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 263 | اسم المستخدم المراد حجزه | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 273 | جارٍ الحجز… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 273 | حجز اليوزر | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 287 | {/* قائمة الأسماء الـ36 الرأسية بالترتيب المحدد — من الخادم وحده. */} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 300 | المالك الحالي: @{row.ownerUsername} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 316 | منح | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 326 | القائمة من الخادم وحده: 36 اسماً مميزاً مرتبة a-z ثم 0-9، والعدّادات مستقلة عن الحجوزات | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 327 | اليدوية. المنح والحجز يتحققان خادمياً (admin.users.manage) ويُسجَّلان في سجل التدقيق. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 334 | منح اليوزر @${grantUsername} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 334 | منح يوزر | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 340 | ابحث باسم المستخدم الحالي للحساب المستهدف، ثم اختره لتأكيد المنح. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 355 | اسم المستخدم الحالي | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 356 | بحث عن حساب باسم المستخدم | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 364 | جارٍ البحث… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 364 | بحث | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 402 | سيُمنح اليوزر @{grantUsername} للحساب @{selectedOwner}. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 414 | جارٍ المنح… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 414 | تأكيد المنح | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/UsernamesSection.tsx | 424 | رجوع | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ui.tsx | 127 | بحث | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ui.tsx | 146 | مسح البحث | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ui.tsx | 227 | السابق | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ui.tsx | 235 | صفحة {page} من {pages} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ui.tsx | 238 | التالي | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ui.tsx | 345 | إغلاق | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ui.tsx | 393 | رجوع | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ui.tsx | 498 | جارٍ التنفيذ… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ui.tsx | 516 | إلغاء | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ui.tsx | 558 | جارٍ التحميل… | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/console/ui.tsx | 588 | رفض الخادم: ${result.error ?? 'سبب غير معلن'} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/console/ui.tsx | 592 | فشل الطلب: ${error instanceof Error ? error.message : 'خطأ غير متوقع'} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/suspension/SuspensionAppealForm.tsx | 143 | اشرح بإيجاز سبب اعتقادك بأن تعليق الحساب كان غير صحيح. سيقوم فريقنا بمراجعة طلبك. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/suspension/SuspensionAppealForm.tsx | 153 | اكتب تفاصيل اعتراضك هنا بوضوح... | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/suspension/SuspensionAppealForm.tsx | 213 | يُضغط الملف ويُفحص قبل الإرسال. قد يستغرق لحظات. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/suspension/SuspensionAppealForm.tsx | 222 | إزالة الملف | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/suspension/SuspensionAppealForm.tsx | 233 | معاينة الصورة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/suspension/SuspensionAppealForm.tsx | 290 | إلغاء | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/suspension/SuspensionAppealForm.tsx | 299 | جارٍ الإرسال... | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/suspension/SuspensionAppealForm.tsx | 299 | جارٍ التجهيز... | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/suspension/SuspensionAppealForm.tsx | 299 | إرسال الطلب | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/suspension/SuspensionIdentity.tsx | 40 | حسابك | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/suspension/SuspensionPendingPage.tsx | 27 | قيد المراجعة | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/suspension/SuspensionPendingPage.tsx | 32 | يقوم فريقنا حالياً بمراجعة طلبك. ستظهر النتيجة هنا فور صدور القرار. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/suspension/SuspensionPendingPage.tsx | 35 | لا يمكنك إرسال طلب مراجعة جديد حتى يتم البت في الطلب الحالي. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/suspension/SuspensionPendingPage.tsx | 39 | أُرسل في {formatAppealDate(appeal?.created_at)} —{' '} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/suspension/SuspensionPendingPage.tsx | 40 | قيد المراجعة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/suspension/SuspensionResultPage.tsx | 41 | مرفوض | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/suspension/SuspensionResultPage.tsx | 41 | مقبول | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/suspension/SuspensionResultPage.tsx | 65 | يوجد تعطيل آخر فعّال على الحساب؛ يُرفع بقرار مستقل. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/suspension/SuspensionResultPage.tsx | 78 | تحديث الحالة | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/suspension/SuspensionResultPage.tsx | 84 | تسجيل الخروج | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/suspension/SuspensionStatusPage.tsx | 33 | ينتهي تعطيل حسابك في ${formatAppealDate(suspension.end_at)}. | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/components/suspension/SuspensionStatusPage.tsx | 34 | لا توجد مهلة مضمونة لمراجعة الطلب؛ يُراجع فريق الإدارة الطلبات يدوياً. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/suspension/SuspensionStatusPage.tsx | 43 | تم تعليق حسابك بسبب:{' '} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/suspension/SuspensionStatusPage.tsx | 44 | لم يُسجَّل سبب نصّي لهذا التعطيل. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/suspension/SuspensionStatusPage.tsx | 45 | {' '}وفق{' '} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/suspension/SuspensionStatusPage.tsx | 47 | شروط الاستخدام | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/suspension/SuspensionStatusPage.tsx | 49 | {' '}وإرشادات المجتمع. لا يمكن للآخرين رؤية ملفك الشخصي أو التفاعل معه في الوقت الحالي. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/suspension/SuspensionStatusPage.tsx | 53 | إذا كنت تعتقد أن هذا الإجراء تم عن طريق الخطأ، يمكنك طلب مراجعة القرار. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/components/suspension/SuspensionStatusPage.tsx | 65 | طلبك قيد المراجعة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/suspension/SuspensionStatusPage.tsx | 65 | طلب مراجعة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/components/suspension/SuspensionStatusPage.tsx | 69 | تسجيل الخروج | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| features/admin-panel/console/appealAttachmentDisplay.ts | 48 | عرض الصورة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/appealAttachmentDisplay.ts | 48 | عرض المرفق | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/appealAttachmentDisplay.ts | 57 | مرفق | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 25 | غير متاح | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 58 | دائم | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 59 | مؤقت حتى ${formatAdminDate(endAt)} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 65 | الكل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 66 | الحظر والتعطيل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 67 | الصلاحيات | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 68 | الترويج | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 73 | لا يوجد عمود توثيق في مخطط قاعدة البيانات، فلا تُعرض شارة توثيق غير حقيقية. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 76 | لا يوجد حقل دولة في مخطط الملفات. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 79 | لا يُجمع عنوان IP ولا بصمة جهاز من المتصفح، ولا يوجد جدول سجلات اتصال. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 83 | الحذف النهائي معطّل: لا توجد سياسة احتفاظ/حذف معتمدة من الخادم. لا يُحذف أي حساب أو بياناته من الواجهة. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 87 | المنح والسحب الفرديان مفعّلان خادمياً: تُمنح صلاحيات المجتمع وحدها، ولا تُمنح المالية ولا الرسمية ولا إدارة الأدوار، ولا تُمس الحسابات المعت | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 91 | مراجعة الرسائل مقيّدة ببلاغ رسالة حقيقي: لا قائمة محادثات ولا بحث يفتح رسائل، ولا فتح بلا بلاغ مؤهل، ولا فتح بطعن وحده. كل فتح يكتب سبباً وي | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 97 | حساب إداري | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 99 | حساب مالي | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 101 | حساب رسمي | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 104 | حساب عادي | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 112 | طعن جديد | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 114 | قيد المراجعة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 116 | مقبول — ألغي الحظر | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 118 | مرفوض | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 120 | غير محدد | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 128 | نشط | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 130 | ملغى | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 132 | غير محدد | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 142 | ملغى | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 143 | بلا نهاية محددة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 146 | منتهٍ | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 147 | نشط حتى ${formatAdminDate(promotedUntil)} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 154 | قصة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 156 | ريل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 158 | حساب | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 160 | تعليق | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 162 | منشور | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 170 | بلاغ قصة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 172 | بلاغ حساب | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 174 | بلاغ تعليق | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 176 | بلاغ منشور | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 178 | مصدر غير محدد | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 186 | حذف المحتوى الهدف | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 188 | تعطيل الحساب الهدف | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 190 | رفض البلاغ | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 192 | غير محدد | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 198 | هدف البلاغ يخالف صاحب المحتوى؛ لا يُخمَّن حساب بديل. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 200 | المنشور المرتبط غير موجود؛ لا يمكن التحقق من ملكية الهدف، فلا يُعرض حساب ولا يُعطّل. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 202 | لا علاقة موثوقة تربط البلاغ بحساب هدف؛ البيانات غير متاحة. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 209 | قيد المراجعة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 211 | تم الحسم | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 213 | مرفوض | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 215 | غير محدد | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 221 | منفّذ | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 221 | مرفوض | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 226 | عرض بيانات مستخدم | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 227 | تعطيل حساب | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 228 | إعادة تفعيل حساب | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 229 | حذف نهائي مرفوض | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 230 | تقديم طعن | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 231 | فتح محادثة طعن | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 232 | رد على طعن | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 233 | حسم طعن | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 234 | ترويج منشور | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 235 | إلغاء ترويج منشور | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 236 | حسم بلاغ | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 237 | قرار بلاغ | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 238 | عرض تفاصيل بلاغ | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 239 | طلب مراجعة رسائل مرفوض | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 240 | فتح مراجعة بلاغ رسالة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 241 | جلب سياق بلاغ رسالة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 242 | إغلاق مراجعة رسائل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 243 | منح صلاحية مرفوض | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 244 | سحب صلاحية مرفوض | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 245 | منح صلاحية | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 246 | سحب صلاحية | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 247 | منح الأنيميشن | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 248 | سحب الأنيميشن | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 253 | غير محدد | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 261 | حساب | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 263 | ملف شخصي | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 265 | طعن | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 267 | تعطيل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 269 | منشور | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 271 | رسالة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 273 | بلاغ منشور | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 275 | بلاغ قصة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 277 | بلاغ حساب | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 279 | غير محدد | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 289 | بدون اسم | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 295 | بدون اسم مستخدم | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 309 | بدون اسم | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 311 | حساب مسجّل بلا ملف شخصي | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 352 | الحسابات والمستخدمون | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 353 | عرض الحسابات وبياناتها المسموحة. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 358 | التعطيل والطعون | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 359 | تعطيل الحسابات وإعادة تفعيلها وحسم الطعون. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 364 | إدارة المحتوى | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 365 | إشراف المحتوى المخالف. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 370 | التوصية والترويج | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 371 | توصية المنشورات وترويجها بمدة محددة. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 376 | مراجعة البلاغات | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 377 | مراجعة البلاغات وحسمها. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 382 | بلاغات المشاكل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 383 | الاطلاع على بلاغات المشاكل والأعطال التي يرسلها المستخدمون وصورها. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 388 | مراجعة الرسائل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 389 | مراجعة بلاغات الرسائل: بلاغ حقيقي وسبب مسجّل وسياق 25 رسالة فقط. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 394 | سجلات التدقيق | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 395 | قراءة سجل التدقيق الإداري. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 400 | فحص النظام والإشعارات | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 401 | مراقبة الإشعارات وتشخيص النظام، وتشغيل الإعلانات العادية وحدود إدارتها. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 429 | إدارة الأدوار والصلاحيات | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 431 | منح الصلاحيات الفردية وسحبها على الحسابات المسجّلة؛ محصورة في الحساب الإداري المعتمد ولا تُمنح لغيره. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 437 | الخزينة والمالية | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 439 | صلاحيات مالية محصورة في الحساب المالي المعتمد؛ تُعرض كاملة في القائمة ولا تُمنح من اللوحة. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 451 | منح الهدايا | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 452 | السماح للحساب بإرسال الهدايا مجاناً دون خصم العملات أو مشاهدة الإعلانات. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 466 | منح الأنيميشن | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/format.ts | 468 | تشغيل حركة الدخول السينمائية في الملف الشخصي لهذا الحساب أو سحبها منه. استحقاق مستقل لا يمنح أي صلاحية إدارية. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/menu.ts | 26 | تعطيل الحساب | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/menu.ts | 32 | توثيق الحساب | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/menu.ts | 38 | عرض بيانات المستخدم | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/menu.ts | 44 | حذف الحساب نهائياً | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/menu.ts | 61 | إلغاء التعطيل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/menu.ts | 61 | تعطيل الحساب | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/menu.ts | 62 | إلغاء توثيق الحساب | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/menu.ts | 62 | توثيق الحساب | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/reportTarget.ts | 21 | العنصر المبلّغ عنه لم يعد متاحاً | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/reportTarget.ts | 43 | عرض المنشور | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/reportTarget.ts | 45 | عرض الريل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/reportTarget.ts | 47 | عرض الستوري | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/reportTarget.ts | 49 | عرض الملف الشخصي | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/reportTarget.ts | 51 | عرض التعليق | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/reportTarget.ts | 53 | عرض العنصر | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/sections.ts | 38 | الحسابات والمستخدمون | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/sections.ts | 39 | الطعن | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/sections.ts | 40 | المحتوى والتوصية والترويج | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/sections.ts | 41 | البلاغات | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/sections.ts | 42 | مراجعة الرسائل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/sections.ts | 43 | الأدوار والصلاحيات | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/sections.ts | 44 | سجلات التدقيق | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/sections.ts | 45 | فحص النظام والإشعارات | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/sections.ts | 46 | بلاغات المشاكل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/sections.ts | 47 | إدارة الإعلانات | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/sections.ts | 48 | إرسال إشعار | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/sections.ts | 49 | مكتبة الأصوات | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/sections.ts | 50 | الرقم التأسيسي | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/console/sections.ts | 51 | اليوزرات | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/hooks/useMySuspension.ts | 69 | تعذّر التحقق من حالة التعطيل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 69 | قراءة الأرصدة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 69 | الاطلاع على أرصدة المستخدمين والخزينة. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 70 | قراءة المدفوعات | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 70 | الاطلاع على المدفوعات وأعلى الحزم. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 71 | التحويلات المالية | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 71 | تنفيذ التحويلات المالية وعمليات الخزينة. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 72 | طلبات السحب | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 72 | مراجعة واعتماد طلبات السحب. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 73 | السجلات المالية | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 73 | الاطلاع على السجلات المالية والتدقيق المالي. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 75 | إدارة الحسابات والمستخدمين | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 75 | عرض وإدارة الحسابات والمستخدمين. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 76 | التعطيل والحذف والطعون | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 76 | تعطيل الحسابات مؤقتاً/ دائماً ومراجعة الطعون. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 77 | الحذف النهائي الآمن | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 77 | حذف الحسابات وفق سياسة احتفاظ آمنة. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 78 | إدارة المحتوى | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 78 | إدارة المنشورات والقصص والتعليقات وحذف المخالف. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 79 | توصية المنشورات وترويجها | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 79 | توصية المنشورات وترويجها وترتيب أولويتها. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 80 | البلاغات والمراجعة القانونية | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 80 | مراجعة البلاغات الرسمية وحلّها. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 81 | قراءة بلاغات المشاكل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 81 | الاطلاع على بلاغات المشاكل والأعطال التي يرسلها المستخدمون وصورها. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 82 | مراجعة الرسائل المصرح بها | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 82 | الاطلاع على الرسائل فقط بمرجع قانوني/بلاغ موثّق. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 83 | إدارة الأدوار والصلاحيات | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 83 | منح/سحب صلاحيات مفوّضة مضبوطة. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 84 | أدوات فحص النظام والإشعارات | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 84 | مراقبة الإشعارات وتشخيص النظام. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 85 | إدارة الإعلانات | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 85 | تشغيل/إيقاف الإعلانات العادية وحدودها لكل موضع (لا علاقة لها بالمكافأة). | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 86 | سجلات التدقيق | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 86 | الاطلاع على سجل التدقيق الإداري. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 87 | منح الهدايا مجاناً | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 87 | إرسال الهدايا ونقاط الشعبية دون خصم العملات أو مشاهدة إعلانات المكافآت. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 174 | التفويض محصور في الحسابات الإدارية فقط. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 177 | هذه الصلاحية غير قابلة للتفويض (مالية أو إدارة أدوار). | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 182 | لا يمكن منح صلاحيات إدارية لغير الحسابات الإدارية. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/permissions/catalog.ts | 190 | المفوّض لا يملك هذه الصلاحية ليمنحها. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/appealAttachments.ts | 62 | الجلسة غير متاحة؛ لم يُرفع الملف. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/appealAttachments.ts | 68 | عميل التخزين غير متاح؛ لم يُرفع الملف. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/appealAttachments.ts | 75 | تعذّر رفع الملف. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/appealAttachments.ts | 78 | تعذّر رفع الملف. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/appealAttachments.ts | 87 | عميل التخزين غير متاح. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/appealAttachments.ts | 88 | لا يوجد مرفق لهذا الطعن. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/appealAttachments.ts | 94 | تعذّر إنشاء رابط العرض. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/appealAttachments.ts | 98 | تعذّر إنشاء رابط العرض. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/appealPolicy.ts | 52 | اكتب سبباً من ${APPEAL_MIN_REASON_LENGTH} أحرف على الأقل. | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/services/appealPolicy.ts | 53 | أرفق صورة أو مستنداً داعماً لطلبك. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/appealPolicy.ts | 54 | الملفات المسموحة: PNG أو JPG أو WEBP أو PDF أو DOC أو DOCX فقط. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/appealPolicy.ts | 55 | حجم الملف يجب ألا يتجاوز 10 ميجابايت. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/appealPolicy.ts | 56 | الملف المختار فارغ؛ اختر ملفاً آخر. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/appealPolicy.ts | 57 | لديك طلب مفتوح قيد المراجعة؛ لا يمكن إرسال طلب جديد قبل حسمه. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/appealPolicy.ts | 58 | تعذّر إرسال الطلب. حاول مجدداً. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/appealPolicy.ts | 127 | جديد | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/appealPolicy.ts | 128 | قيد المراجعة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/appealPolicy.ts | 129 | مقبول | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/appealPolicy.ts | 130 | مرفوض | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/appealPolicy.ts | 149 | تم قبول طلب المراجعة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/appealPolicy.ts | 150 | أُلغي تعطيل حسابك، ويُفتح التطبيق تلقائياً خلال لحظات. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/appealPolicy.ts | 155 | تم رفض طلب المراجعة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/appealPolicy.ts | 158 | بقي التعطيل فعّالاً بعد مراجعة طلبك. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/appealPolicy.ts | 163 | طلبك قيد المراجعة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/appealPolicy.ts | 164 | استُلم طلبك ويُراجعه فريق الإدارة. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/appealPolicy.ts | 169 | طلبك قيد المراجعة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/appealPolicy.ts | 170 | استُلم طلبك ويُراجعه فريق الإدارة. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 82 | عميل Supabase غير متاح؛ العملية لم تُنفّذ. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 85 | فشل استدعاء الخادم. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 87 | نتيجة خادم غير صالحة؛ رُفضت العملية. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 90 | استثناء غير متوقع. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 202 | عميل Supabase غير متاح؛ العملية لم تُنفّذ. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 211 | فشل استدعاء الخادم. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 212 | نتيجة خادم غير صالحة؛ رُفضت العملية. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 216 | رُفض القرار على الخادم. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 230 | استثناء غير متوقع. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 259 | رُفض فتح مراجعة الرسائل. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 275 | عميل Supabase غير متاح؛ العملية لم تُنفّذ. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 282 | فشل استدعاء الخادم. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 285 | نتيجة خادم غير صالحة؛ رُفض الفتح. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 287 | استثناء غير متوقع. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 296 | عميل Supabase غير متاح؛ العملية لم تُنفّذ. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 301 | فشل استدعاء الخادم. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 304 | نتيجة خادم غير صالحة؛ رُفض الجلب. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 306 | استثناء غير متوقع. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 315 | عميل Supabase غير متاح؛ العملية لم تُنفّذ. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 320 | فشل استدعاء الخادم. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 324 | رُفض إغلاق المراجعة. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 329 | استثناء غير متوقع. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 392 | عميل Supabase غير متاح؛ العملية لم تُنفّذ. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 397 | فشل استدعاء الخادم. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 400 | رفض الخادم عرض سجل الرسائل. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 402 | استثناء غير متوقع. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 441 | عميل Supabase غير متاح؛ لم تُقرأ الصورة. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 447 | تعذّر تجهيز رابط موقّع للصورة. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 451 | استثناء غير متوقع أثناء قراءة الصورة. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 478 | عميل Supabase غير متاح؛ العملية لم تُنفّذ. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 481 | فشل استدعاء الخادم. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 485 | نتيجة خادم غير صالحة؛ لم يُحذف الصوت. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 499 | استثناء غير متوقع. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 508 | أدخل اسماً للصوت. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 510 | الاسم طويل جداً؛ الحد الأقصى ${ADMIN_SOUND_TITLE_MAX_LENGTH} حرفاً. | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 513 | عميل Supabase غير متاح؛ العملية لم تُنفّذ. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 519 | فشل استدعاء الخادم. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 523 | نتيجة خادم غير صالحة؛ لم يُغيّر الاسم. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/console.ts | 536 | استثناء غير متوقع. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/rpc.ts | 78 | عميل Supabase غير متاح؛ العملية لم تُنفّذ. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/rpc.ts | 83 | فشل استدعاء الخادم. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/rpc.ts | 88 | نتيجة خادم غير صالحة؛ رُفضت العملية. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/rpc.ts | 92 | استثناء غير متوقع. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/rpc.ts | 259 | قرار إداري | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/rpc.ts | 420 | عميل Supabase غير متاح؛ العملية لم تُنفّذ. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/rpc.ts | 426 | تعذّر تنفيذ طلب الحذف. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/rpc.ts | 430 | لم يؤكد الخادم حذف المستخدم. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/rpc.ts | 434 | فشل طلب الحذف. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/rpc.ts | 597 | رفض الخادم العملية دون بيان السبب. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/rpc.ts | 610 | عميل Supabase غير متاح؛ العملية لم تُنفّذ. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/rpc.ts | 615 | فشل استدعاء الخادم. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/rpc.ts | 619 | نتيجة خادم غير صالحة؛ رُفضت العملية. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/rpc.ts | 623 | استثناء غير متوقع. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/rpc.ts | 701 | عميل Supabase غير متاح لهذه الجلسة | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/rpc.ts | 706 | تعذّر التحقق من حالة التعطيل | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/rpc.ts | 707 | استجابة غير صالحة من الخادم | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/rpc.ts | 718 | خطأ غير متوقع | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/rpc.ts | 939 | رفض الخادم العملية دون بيان السبب. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/rpc.ts | 952 | عميل Supabase غير متاح؛ العملية لم تُنفّذ. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/rpc.ts | 957 | فشل استدعاء الخادم. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/rpc.ts | 961 | نتيجة خادم غير صالحة؛ رُفضت العملية. | — | admin | ثابت | الملف غير محوَّل |  |
| features/admin-panel/services/rpc.ts | 965 | استثناء غير متوقع. | — | admin | ثابت | الملف غير محوَّل |  |
| features/core-accounts/admin/guard.ts | 28 | الجلسة غير محسومة أو غير مصادقة | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/admin/guard.ts | 32 | دخول لوحة الإدارة محصور في الحسابات الإدارية فقط؛ دورك الحالي:  | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/admin/service.ts | 50 | فشل جلب الدور من الخادم؛ الجلسة غير محسومة. | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/admin/service.ts | 59 | لم يؤكد الخادم صلاحية المسؤول لهذه الجلسة. | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/admin/service.ts | 63 | الحساب المالي لا يدخل لوحة الإدارة المجتمعية. | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/admin/service.ts | 69 | دخول لوحة الإدارة محصور في الحسابات الإدارية فقط؛ دورك الحالي:  | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/admin/service.ts | 78 | غير مصرح | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/admin/service.ts | 82 | صلاحية محصورة في المؤسس | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/admin/service.ts | 83 | هذه العملية محصورة في المؤسس فقط | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/admin/service.ts | 88 | آلية حظر المستخدمين غير مربوطة بخادم آمن — العملية لم تُنفذ | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/admin/service.ts | 101 | غير مصرح | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/admin/service.ts | 105 | صلاحية محصورة في المؤسس | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/admin/service.ts | 106 | هذه العملية محصورة في المؤسس فقط | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/admin/service.ts | 111 | آلية الإشراف على المحتوى غير مربوطة بخادم آمن — العملية لم تُنفذ | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/admin/service.ts | 117 | غير مصرح | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/admin/service.ts | 121 | قراءة التدقيق محصورة في المؤسس فقط | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/components/AdminDashboard.tsx | 48 | غير محدد | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/components/AdminDashboard.tsx | 61 | للمؤسس والمسؤول ({'ani.mohammed2000@gmail.com'}). ممنوع من صلاحيات المؤسس المالية. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/components/AdminDashboard.tsx | 80 | إدارة المستخدمين | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/components/AdminDashboard.tsx | 81 | اختبار من لوحة الإدارة | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/components/AdminDashboard.tsx | 82 | تنفيذ إجراء تجريبي (معلق الربط) | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/components/AdminDashboard.tsx | 89 | الإشراف على المحتوى | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/components/AdminDashboard.tsx | 90 | اختبار الإشراف | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/components/AdminDashboard.tsx | 91 | إشراف تجريبي (معلق الربط) | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/components/AdminDashboard.tsx | 100 | قراءة التدقيق | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/components/AdminDashboard.tsx | 102 | جلب السجل (معلق الربط) | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/components/AdminDashboard.tsx | 110 | لا يمكن لهذا الحساب الوصول إلى العمليات المالية للمؤسس، ولا تعديل جدول المؤسسين | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/components/AdminDashboard.tsx | 111 | (sandbox.founders)، ولا تغيير دور أي مؤسس. أي محاولة تُسجل وتُرفض من الخادم. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/components/AdminDashboard.tsx | 123 | مسموح | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/components/AdminDashboard.tsx | 123 | ممنوع | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/components/CoreAccountNav.tsx | 20 | لوحة المؤسس | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/components/CoreAccountNav.tsx | 21 | لوحة الإدارة | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/components/CoreAccountNav.tsx | 22 | الحساب الرسمي | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/components/FounderPanel.tsx | 58 | غير محدد | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/components/FounderPanel.tsx | 71 | متاحة فقط لحساب المؤسس ({'anilaw2000@gmail.com'}). التحقق المالي من sandbox.founders. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/components/FounderPanel.tsx | 79 | مؤسس معتمد من الخادم | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/components/FounderPanel.tsx | 79 | غير معتمد كمؤسس في السandbox | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/components/FounderPanel.tsx | 79 | غير محسوم | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/components/FounderPanel.tsx | 83 | مؤسس | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/components/FounderPanel.tsx | 83 | غير مؤسس | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/components/FounderPanel.tsx | 101 | هذه العمليات تُنفّذ عبر دوال RPC مؤمنة في الخادم، وتُسجل في سجل التدقيق. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/components/FounderPanel.tsx | 102 | responsible عن التحقق النهائي هو sandbox.founders. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/components/FounderPanel.tsx | 105 | تُفتح نموذج منح العملات بعد ربط النموذج بالخادم | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/components/FounderPanel.tsx | 106 | منح عملات تجريبية | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/components/FounderPanel.tsx | 108 | تُفتح نموذج الاسترداد بعد ربط النموذج بالخادم | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/components/FounderPanel.tsx | 109 | استرداد شحن | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/components/FounderPanel.tsx | 121 | عرض مرجعي للجرد المالي، للقراءة فقط: لا يُنفّذ عملية مالية، ولا يغيّر أي رصيد، | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/components/FounderPanel.tsx | 122 | ولا يعني أن الخزينة مكتملة. المحتوى يأتي من مصدر خاص بعد التحقق الخادمي. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/components/FounderPanel.tsx | 128 | فتح شاشة الجرد المالي | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/components/FounderPanel.tsx | 141 | إضافة/إزالة المؤسسين تُنفّذ عبر SQL خادمي فقط؛ لا تُرسل أي ادعاء بمنصب المؤسس من المتصفح. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/components/FounderPanel.tsx | 144 | ربط إدارة المؤسسين (قيد الانتظار) | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/components/FounderPanel.tsx | 152 | الدور: ${role} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| features/core-accounts/components/FounderPanel.tsx | 152 | الدور غير محسوم | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/components/OfficialComposer.tsx | 50 | غير محدد | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/components/OfficialComposer.tsx | 62 | منشور رسمي من واجهة الحساب الرسمي | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/components/OfficialComposer.tsx | 66 | تم إنشاء المنشور الرسمي (تجريبي) | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/components/OfficialComposer.tsx | 68 | فشل إنشاء المنشور | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/components/OfficialComposer.tsx | 77 | إعلان رسمي من واجهة الحساب الرسمي | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/components/OfficialComposer.tsx | 81 | تم إرسال الإعلان (تجريبي) | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/components/OfficialComposer.tsx | 83 | فشل إرسال الإعلان | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/components/OfficialComposer.tsx | 93 | للنشر والإعلانات والتنبيهات الرسمية ({'ilawyerm.a.a@gmail.com'}). | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/components/OfficialComposer.tsx | 94 | لا صلاحيات مؤسس أو إدارة عليا. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/components/OfficialComposer.tsx | 114 | اكتب المنشور الرسمي... | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/components/OfficialComposer.tsx | 116 | نشر منشور رسمي | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/components/OfficialComposer.tsx | 124 | محتوى الإعلان... | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/components/OfficialComposer.tsx | 126 | إرسال إعلان | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/components/OfficialComposer.tsx | 135 | هذا الحساب لا يصل إلى لوحة المؤسس ولا لوحة الإدارة، ولا يمكنه تغيير أي دور أو | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/components/OfficialComposer.tsx | 136 | الوصول إلى العمليات المالية. جميع العمليات تُسجل في سجل التدقيق. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/components/RoleGate.tsx | 25 | الدور الحالي لا يحمل هذه الصلاحية. | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/founder/guard.ts | 30 | الجلسة غير محسومة أو غير مصادقة | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/founder/guard.ts | 34 | هذه العملية محصورة في المؤسس فقط؛ دورك الحالي:  | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/founder/service.ts | 72 | محاولة منح غير مصرح بها:  | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/founder/service.ts | 75 | غير مصرح | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/founder/service.ts | 110 | محاولة استرداد غير مصرح بها:  | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/founder/service.ts | 113 | غير مصرح | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/official/guard.ts | 17 | الجلسة غير محسومة أو غير مصادقة | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/official/guard.ts | 21 | واجهة الحساب الرسمي محصورة في الحساب الرسمي والمسؤول والمؤسس فقط؛ دورك الحالي:  | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/official/service.ts | 30 | دخول واجهة الحساب الرسمي محصور في الحساب الرسمي (والمؤسس/المسؤول)؛ دورك الحالي:  | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/official/service.ts | 30 | غير محدد | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/official/service.ts | 34 | لم يُؤكد الخادم صلاحية الحساب الرسمي لهذه الجلسة. | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/official/service.ts | 43 | غير مصرح | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/official/service.ts | 47 | منشور رسمي | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/official/service.ts | 48 | آلية نشر المنشورات الرسمية غير مربوطة بخادم آمن — العملية لم تُنفذ | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/official/service.ts | 59 | غير مصرح | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/official/service.ts | 63 | إعلان رسمي | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/official/service.ts | 64 | آلية إرسال الإعلانات الرسمية غير مربوطة بخادم آمن — العملية لم تُنفذ | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/roles/definitions.ts | 50 | عرض الحسابات الأساسية | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/roles/definitions.ts | 51 | الاطلاع على قائمة الحسابات الأساسية وأدوارها. | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/roles/definitions.ts | 56 | تعديل الحسابات الأساسية | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/roles/definitions.ts | 57 | تعديل بيانات الحسابات الأساسية (معطّل — لا دور مسموح). | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/roles/definitions.ts | 62 | قراءة البيانات المالية للمؤسس | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/roles/definitions.ts | 63 | الاطلاع على السجل المالي والإجماليات عبر sandbox.founders. | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/roles/definitions.ts | 68 | كتابة العمليات المالية للمؤسس | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/roles/definitions.ts | 69 | منح عملات، استرداد، تفعيل اشتراكات، إلخ (مؤسس فقط). | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/roles/definitions.ts | 74 | إدارة أدوار المؤسسين | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/roles/definitions.ts | 75 | إضافة/إزالة المؤسسين من sandbox.founders (معطّل — لا دور مسموح). | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/roles/definitions.ts | 80 | إدارة المستخدمين | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/roles/definitions.ts | 81 | عرض وتعديل وحظر المستخدمين العاديين. | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/roles/definitions.ts | 86 | إدارة البلاغات | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/roles/definitions.ts | 87 | مراجعة البلاغات وحلها وحذف المحتوى المخالف. | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/roles/definitions.ts | 92 | الإشراف على المحتوى | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/roles/definitions.ts | 93 | إخفاء/حذف المنشورات والتعليقات والإبلاغات. | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/roles/definitions.ts | 98 | قراءة سجل التدقيق الإداري | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/roles/definitions.ts | 99 | الاطلاع على إجراءات المسؤولين المسجلة. | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/roles/definitions.ts | 104 | إنشاء منشورات رسمية | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/roles/definitions.ts | 105 | نشر منشورات باسم الحساب الرسمي. | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/roles/definitions.ts | 110 | إنشاء إعلانات رسمية | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/roles/definitions.ts | 111 | نشر إعلانات وتنبيهات رسمية تصل للمستخدمين. | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/roles/definitions.ts | 116 | إرسال تنبيهات رسمية | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/roles/definitions.ts | 117 | إرسال إشعارات نظامية للمستخدمين. | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/services/audit.ts | 35 | [core-accounts] عميل Supabase غير متاح؛ التدقيق غير متاح: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| features/core-accounts/services/audit.ts | 49 | [core-accounts] دالة التدقيق aani_core_audit_log غير متاحة أو فشلت: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| features/core-accounts/services/audit.ts | 54 | [core-accounts] استثناء أثناء تسجيل التدقيق: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| features/core-accounts/services/rbac.ts | 68 | [core-accounts] الربط القديم للدور غير متاح: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| features/core-accounts/services/rbac.ts | 73 | [core-accounts] فشل حل الدور من الخادم: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| features/core-accounts/services/rbac.ts | 117 | [core-accounts] فشل التحقق من الصلاحية من الخادم: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| features/core-accounts/services/rbac.ts | 122 | [core-accounts] استثناء أثناء التحقق من الصلاحية: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| features/core-accounts/services/rbac.ts | 143 | [core-accounts] فشل التحقق من ${name} من الخادم: | — | common | ديناميكي (template) | الملف غير محوَّل | سجل تقني (console) |
| features/core-accounts/services/rbac.ts | 148 | [core-accounts] استثناء أثناء التحقق من ${name}: | — | common | ديناميكي (template) | الملف غير محوَّل | سجل تقني (console) |
| features/core-accounts/treasury-inventory/access.ts | 36 | المؤسس المالي | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/treasury-inventory/access.ts | 38 | الحساب الإداري | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/treasury-inventory/access.ts | 40 | الحساب الرسمي | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/treasury-inventory/access.ts | 42 | حساب عادي | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/treasury-inventory/access.ts | 44 | غير محسوم | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/treasury-inventory/access.ts | 59 | تعذّر التحقق خادمياً من هوية الحساب أو صلاحيته: ${input.error.message} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| features/core-accounts/treasury-inventory/access.ts | 69 | الجلسة غير محسومة أو غير مصادقة: الدور يُقرأ من الخادم وحده (aani_current_account_role)، ولا يُشتق في الواجهة. | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/treasury-inventory/access.ts | 75 | هذه الشاشة محصورة في المؤسس المالي وحده. دورك الحالي: ${coreRoleLabel(input.role)}. | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| features/core-accounts/treasury-inventory/access.ts | 82 | صلاحية المؤسس المالي غير مؤكدة خادمياً (aani_has_permission: core.founder.financial.read)؛ لا يُعرض التقرير بلا تحقق خادمي. | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/treasury-inventory/components/FinancialInventoryPage.tsx | 110 | جارٍ التحقق خادمياً من هوية الحساب وصلاحيته… | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/treasury-inventory/components/FinancialInventoryPage.tsx | 127 | غير مصرّح بالدخول. {access.reason} | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/treasury-inventory/components/FinancialInventoryPage.tsx | 130 | دورك الحالي: {coreRoleLabel(role)}. الشاشة مرجعية للجرد المالي وحده، ولا تُنفّذ أي | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/treasury-inventory/components/FinancialInventoryPage.tsx | 131 | عملية مالية. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/treasury-inventory/components/FinancialInventoryPage.tsx | 139 | إعادة التحقق | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/treasury-inventory/components/FinancialInventoryPage.tsx | 146 | رجوع إلى واجهة المؤسس | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/treasury-inventory/components/FinancialInventoryPage.tsx | 163 | رجوع | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/treasury-inventory/components/FinancialInventoryPage.tsx | 174 | هذه الشاشة مرجع للجرد فقط، ولا تعني اكتمال الخزينة أو جاهزية العمليات المالية | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/treasury-inventory/components/FinancialInventoryPage.tsx | 175 | الحقيقية. لا تُنفّذ أي عملية مالية، ولا تعرض أرقاماً غير قادمة من مصدر الجرد الخاص. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/treasury-inventory/components/FinancialInventoryPage.tsx | 184 | جارٍ جلب محتوى الجرد من المصدر الخاص بعد التحقق الخادمي… | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/treasury-inventory/components/FinancialInventoryPage.tsx | 195 | لا يُعرض أي محتوى بديل ولا نصّ مخترع: المحتوى في مصدر خاص وحده، والدخول إليه | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/treasury-inventory/components/FinancialInventoryPage.tsx | 196 | يحتاج جلسة المؤسس المالي وصلاحيته ونشر المصدر. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/treasury-inventory/components/FinancialInventoryPage.tsx | 203 | إعادة المحاولة | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/treasury-inventory/services/privateReport.ts | 17 | محتوى الجرد محفوظ في مصدر خاص، ولم يُرفع إليه بعد أو أن دالة المصدر غير منشورة. لا يُعرض أي محتوى بديل. | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/treasury-inventory/services/privateReport.ts | 18 | رفض الخادم: هذا المحتوى للمؤسس المالي وحده. | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/treasury-inventory/services/privateReport.ts | 19 | يجب تسجيل الدخول بحساب المؤسس المالي. | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/treasury-inventory/services/privateReport.ts | 20 | المصدر الخاص غير مهيّأ على الخادم بعد. | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/treasury-inventory/services/privateReport.ts | 21 | تعذّر جلب محتوى الجرد من المصدر الخاص. | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/treasury-inventory/services/privateReport.ts | 59 | نتيجة المصدر الخاص غير صالحة؛ لا يُعرض محتوى غير متحقق. | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/types/account.ts | 59 | المؤسس / المشرف الفائق — الصلاحية المالية العليا والتحكم الكامل. | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/types/account.ts | 61 | لا يُشارك صلاحياته المالية مع أي دور آخر. | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/types/account.ts | 62 | مصدر الحقيقة لصلاحياته المالية هو جدول sandbox.founders فقط. | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/types/account.ts | 68 | حساب الإدارة اليومية — المستخدمين، البلاغات، المحتوى، الإشراف. | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/types/account.ts | 70 | ممنوع من الوصول إلى صلاحيات المؤسس المالية. | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/types/account.ts | 71 | ممنوع من تغيير صلاحيات المؤسس أو جدولة المؤسسين. | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/types/account.ts | 77 | حساب آني الرسمي — النشر، الإعلانات، التنبيهات، التواصل الرسمي. | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/types/account.ts | 79 | لا يمتلك صلاحيات المؤسس أو الإدارة العليا. | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/types/account.ts | 80 | ممنوع من دخول لوحة المؤسس أو لوحة الإدارة. | — | common | ثابت | الملف غير محوَّل |  |
| features/core-accounts/types/audit.ts | 12 | action: string; // مثال: 'grant_coins', 'refund_top_up', 'moderate_content', 'manage_role' | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/core-accounts/types/audit.ts | 13 | targetType: string; // مثال: 'user', 'top_up', 'post', 'role' | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| features/post-views/services/postViews.ts | 171 | [post-views] تعذر جلب أعداد المشاهدات: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| features/post-views/services/postViews.ts | 189 | [post-views] تعذر جلب أعداد المشاهدات: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| features/post-views/services/postViews.ts | 203 | [post-views] تعذر تسجيل المشاهدة: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| features/post-views/services/postViews.ts | 209 | [post-views] تعذر تسجيل المشاهدة: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| features/profile-cinematic-entry/service.ts | 140 | تعذّر تنفيذ العملية. | — | profile | ثابت | الملف غير محوَّل |  |
| features/profile-cinematic-entry/service.ts | 144 | استجابة غير متوقعة من الخادم. | — | profile | ثابت | الملف غير محوَّل |  |
| features/profile-cinematic-entry/service.ts | 150 | رفض الخادم العملية. | — | profile | ثابت | الملف غير محوَّل |  |
| features/profile-cinematic-entry/service.ts | 160 | لا حساب محدد. | — | profile | ثابت | الملف غير محوَّل |  |
| features/profile-cinematic-entry/service.ts | 178 | لا حساب محدد. | — | profile | ثابت | الملف غير محوَّل |  |
| features/qi-payments/components/QiPurchasesScreen.tsx | 164 | تعذّر تجهيز مفتاح العملية على هذا الجهاز. | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/components/QiPurchasesScreen.tsx | 224 | وسيلة الدفع الوحيدة: | — | payments | ثابت (JSX) | الملف غير محوَّل |  |
| features/qi-payments/components/QiPurchasesScreen.tsx | 240 | شراء العملات | — | payments | ثابت (JSX) | الملف غير محوَّل |  |
| features/qi-payments/components/QiPurchasesScreen.tsx | 243 | الإضافات والتوثيق | — | payments | ثابت (JSX) | الملف غير محوَّل |  |
| features/qi-payments/components/QiPurchasesScreen.tsx | 246 | السجل والفواتير | — | payments | ثابت (JSX) | الملف غير محوَّل |  |
| features/qi-payments/components/QiPurchasesScreen.tsx | 262 | ${selected.coinAmount?.toLocaleString('ar-IQ')} عملة | — | payments | ديناميكي (template) | الملف غير محوَّل |  |
| features/qi-payments/components/QiPurchasesScreen.tsx | 263 | استحقاق خدمة واحد | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/components/QiPurchasesScreen.tsx | 277 | رجوع | — | payments | ثابت (JSX) | الملف غير محوَّل |  |
| features/qi-payments/components/QiPurchasesScreen.tsx | 280 | جارٍ إنشاء الطلب... | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/components/QiPurchasesScreen.tsx | 280 | متابعة الدفع | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/components/QiPurchasesScreen.tsx | 293 | إعادة المحاولة تستخدم الطلب نفسه ومفتاح العملية ذاته، فلا يُنشأ طلب ثانٍ. | — | payments | ثابت (JSX) | الملف غير محوَّل |  |
| features/qi-payments/components/QiPurchasesScreen.tsx | 304 | جارٍ إعادة المحاولة... | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/components/QiPurchasesScreen.tsx | 304 | إعادة محاولة الدفع | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/components/QiPurchasesScreen.tsx | 314 | جارٍ الإلغاء... | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/components/QiPurchasesScreen.tsx | 314 | إلغاء الطلب | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/components/QiPurchasesScreen.tsx | 318 | عرض السجل | — | payments | ثابت (JSX) | الملف غير محوَّل |  |
| features/qi-payments/components/QiPurchasesScreen.tsx | 329 | تعذّر تحميل السجل الآن. | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/components/QiPurchasesScreen.tsx | 351 | تعذّر تحميل كتالوج الإضافات الآن. | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/components/QiPurchasesScreen.tsx | 364 | شراء بالدفع المباشر | — | payments | ثابت (JSX) | الملف غير محوَّل |  |
| features/qi-payments/components/QiPurchasesScreen.tsx | 374 | تعذّر تحميل الكتالوج الآن. | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/components/QiPurchasesScreen.tsx | 391 | اختيار هذه الباقة | — | payments | ثابت (JSX) | الملف غير محوَّل |  |
| features/qi-payments/components/QiPurchasesScreen.tsx | 398 | لا تُضاف العملات إلا بعد تأكيد الدفع من الخادم، ولا يحدد التطبيق عددها. | — | payments | ثابت (JSX) | الملف غير محوَّل |  |
| features/qi-payments/components/QiPurchasesScreen.tsx | 411 | باقة عملات | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/components/QiPurchasesScreen.tsx | 411 | خدمة رقمية | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/components/QiPurchasesScreen.tsx | 421 | ${order.coinAmount?.toLocaleString('ar-IQ') ?? '—'} عملة | — | payments | ديناميكي (template) | الملف غير محوَّل |  |
| features/qi-payments/components/QiPurchasesScreen.tsx | 422 | استحقاق خدمة | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/model.ts | 14 | بطاقة Qi Mastercard — مصرف الرافدين | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/model.ts | 48 | بانتظار تأكيد الدفع | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/model.ts | 49 | مدفوع ومؤكّد خادمياً | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/model.ts | 50 | فشل الدفع | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/model.ts | 51 | ملغى | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/model.ts | 52 | مسترد | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/model.ts | 56 | لم يكتمل الدفع بعد، ولم تُضف أي عملات. | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/model.ts | 57 | أكّد الخادم الدفع؛ العملات أو الاستحقاق مسجّلة على الخادم. | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/model.ts | 58 | لم ينجح الدفع؛ لم تُضف أي عملات. | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/model.ts | 59 | أُلغي الطلب قبل الدفع؛ لم تُضف أي عملات. | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/model.ts | 60 | سُجّل الاسترداد؛ عُكس ما أمكن من العملات أو أُلغي الاستحقاق. | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/model.ts | 64 | الكتالوج غير مهيّأ بعد. لا تُعرض أسعار أو باقات غير معتمدة من المشغّل. | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/model.ts | 67 | لا مشتريات بعد. تظهر هنا الفواتير وحالة كل عملية. | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/model.ts | 70 | الدفع عبر Qi غير مفعّل بعد: يُنشأ الطلب ويبقى بانتظار الدفع حتى تصل وثائق Qi وحساب التاجر. | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/model.ts | 73 | العودة من صفحة الدفع ليست دليلاً على نجاح العملية: الحالة تُقرأ من الخادم وحده. | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/model.ts | 76 | دفع طلب التوثيق لا يمنح شارة التوثيق. تبقى الموافقة على الشارة في آلية التوثيق الإدارية القائمة، ولا تُكتب من هنا. | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/model.ts | 79 | شراء الإضافات والتوثيق يتم بالدفع المباشر: لا تُخصم أي عملات من المحفظة. | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/model.ts | 90 | ${value.toLocaleString('ar-IQ')} د.ع | — | payments | ديناميكي (template) | الملف غير محوَّل |  |
| features/qi-payments/model.ts | 178 | باقة عملات | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/model.ts | 179 | خدمة رقمية | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/model.ts | 230 | لا طلب توثيق مدفوع بعد. | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/model.ts | 231 | دُفع طلب التوثيق — بانتظار المراجعة الإدارية. | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/model.ts | 232 | استُرد طلب التوثيق؛ لا توثيق مقابل الدفع. | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/model.ts | 236 | طلب التوثيق | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/model.ts | 241 | خدمة رقمية | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/service.ts | 23 | تعذّر تحميل الكتالوج الآن. | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/service.ts | 24 | تعذّر تحميل سجل المشتريات الآن. | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/service.ts | 25 | تعذّر إنشاء طلب الشراء الآن. | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/service.ts | 26 | ردّ الخادم على طلب الشراء غير صالح. | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/service.ts | 100 | تعذّر إلغاء الطلب؛ لم يتغيّر شيء وأعد المحاولة. | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/service.ts | 104 | لم يُلغَ الطلب؛ أعد المحاولة. | — | payments | ثابت | الملف غير محوَّل |  |
| features/qi-payments/service.ts | 106 | أُلغي الطلب قبل الدفع؛ لم تُضف أي عملات. | — | payments | ثابت | الملف غير محوَّل |  |
| hooks/useAppSession.ts | 117 | تعذر استعادة جلسة المستخدم: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| hooks/useAppSession.ts | 121 | تعذر استعادة الجلسة | — | common | ثابت | الملف غير محوَّل |  |
| hooks/useAppSession.ts | 183 | تعذر إعادة تفعيل الحساب عند تسجيل الدخول. | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| hooks/useAppSession.ts | 280 | [session] تعذّر التحقق من حالة توثيق الحساب؛ لم تُعرض الشارة. | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| hooks/useAppSession.ts | 328 | [app] تعذر تحميل الملف الشخصي — لا يُفتح التطبيق قبل تحميله: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| hooks/usePosts.ts | 255 | [posts] عمود مفقود في جدول posts — أُعيد استعلام الريبوست بدونه | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| hooks/usePosts.ts | 260 | [posts] فشل استعلام الريبوست بالأعمدة الصريحة — إعادة المحاولة بكل الأعمدة (*) | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| hooks/usePosts.ts | 425 | [feed] عمود مفقود في جدول posts — أُعيد استعلام الترتيب الشخصي بدونه | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| hooks/usePosts.ts | 430 | [feed] فشل استعلام الترتيب الشخصي بالأعمدة الصريحة — إعادة المحاولة بكل الأعمدة (*) | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| hooks/usePosts.ts | 596 | [feed] تعذر استدعاء get_personalized_feed — الانتقال إلى الترتيب الزمني | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| hooks/usePosts.ts | 608 | [feed] نتيجة الترتيب الشخصي فارغة — الانتقال إلى الترتيب الزمني | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| hooks/usePosts.ts | 617 | [feed] تعذر جلب منشورات الترتيب الشخصي — الانتقال إلى الترتيب الزمني | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| hooks/usePosts.ts | 625 | [feed] لا صفوف منشورات قابلة للاستخدام في الترتيب الشخصي — الانتقال إلى الترتيب الزمني | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| hooks/usePosts.ts | 668 | [feed] الترتيب الشخصي غير مكتمل — الانتقال إلى الترتيب الزمني | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| hooks/usePosts.ts | 688 | [feed] تجهيز التفاعلات لم يُطبَّق (فشل داخلي) — المنشورات تُعرض بلا تجهيز | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| hooks/usePosts.ts | 693 | [feed] فشل تجهيز الترتيب الشخصي — الانتقال إلى الترتيب الزمني | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| hooks/usePosts.ts | 701 | [feed] فشل المسار الشخصي — الانتقال إلى الترتيب الزمني | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| hooks/usePosts.ts | 806 | [reels] تعذر استدعاء get_personalized_reels — الانتقال إلى الترتيب الزمني | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| hooks/usePosts.ts | 817 | [reels] نتيجة RPC غير صالحة أو لا تطابق العقد — الانتقال إلى الترتيب الزمني | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| hooks/usePosts.ts | 822 | [reels] نتيجة ترتيب الريلز فارغة — الانتقال إلى الترتيب الزمني | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| hooks/usePosts.ts | 830 | [reels] تعذر جلب منشورات ترتيب الريلز — الانتقال إلى الترتيب الزمني | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| hooks/usePosts.ts | 840 | [reels] لا صفوف منشورات قابلة للاستخدام في ترتيب الريلز — الانتقال إلى الترتيب الزمني | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| hooks/usePosts.ts | 879 | [reels] ترتيب الريلز غير مكتمل — الانتقال إلى الترتيب الزمني | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| hooks/usePosts.ts | 896 | [reels] تعذر جلب إعادات النشر العامة — الانتقال إلى الترتيب الزمني | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| hooks/usePosts.ts | 912 | [reels] فشل مسار ترتيب الريلز — الانتقال إلى الترتيب الزمني | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| hooks/usePosts.ts | 1014 | تعذر الاتصال بقاعدة البيانات. تحقق من إعدادات Supabase. | — | common | ثابت | الملف غير محوَّل |  |
| hooks/usePosts.ts | 1082 | [posts] عمود مفقود في جدول posts — أُعيد الاستعلام بدونه | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| hooks/usePosts.ts | 1090 | [posts] فشل الاستعلام بالأعمدة الصريحة — إعادة المحاولة بكل الأعمدة (*) | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| hooks/usePosts.ts | 1158 | [reposts] تعذر جلب إعادات نشر الملف الشخصي | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| hooks/usePosts.ts | 1168 | تعذر تحميل إعادات النشر: صلاحيات القراءة (RLS) تمنع قراءة سجلات reposts لهذا الحساب. | — | common | ثابت | الملف غير محوَّل |  |
| hooks/usePosts.ts | 1169 | تعذر تحميل إعادات النشر من قاعدة البيانات. حاول التحديث، وإن استمر الخطأ راجع سجلات التشخيص. | — | common | ثابت | الملف غير محوَّل |  |
| hooks/usePosts.ts | 1196 | [reposts] تعذر جلب المنشورات الأصلية لإعادات النشر | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| hooks/usePosts.ts | 1225 | مستخدم | — | common | ثابت | الملف غير محوَّل |  |
| hooks/usePosts.ts | 1230 | مستخدم | — | common | ثابت | الملف غير محوَّل |  |
| hooks/usePosts.ts | 1269 | [reels] فشل استعلام الريلز | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| hooks/usePosts.ts | 1283 | [reels] الاستعلام أعاد صفوفاً لكن لا أحدها ريل | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| hooks/usePosts.ts | 1291 | [reels] ريلز بلا رابط وسائط (ستظهر شاشة سوداء) | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| hooks/usePosts.ts | 1319 | [posts] فشل جلب المنشورات | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| hooks/usePosts.ts | 1332 | تعذر قراءة المنشورات بسبب صلاحيات جدول posts. راجع GRANT وسياسات RLS في Supabase لدور authenticated. | — | common | ثابت | الملف غير محوَّل |  |
| hooks/usePosts.ts | 1333 | تعذر تحميل ${query === 'reel' ? 'الريلز' : 'المنشورات'}. أعد المحاولة بعد لحظات.${errorDetail} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| hooks/usePosts.ts | 1337 | فشل تحميل المنشورات | — | common | ثابت | الملف غير محوَّل |  |
| hooks/usePosts.ts | 1339 | تعذر تحميل المنشورات. راجع التفاصيل التشخيصية ثم أعد المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| i18n/config.ts | 14 | العربية | — | common | ثابت | الملف غير محوَّل |  |
| i18n/config.ts | 15 | کوردی | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountAuth.ts | 72 | أدخل بريدًا إلكترونيًا أو اسم مستخدم صالحًا أو رقم هاتف (07XX XXX XXXX أو +964…). | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountAuth.ts | 182 | الهاتف | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountAuth.ts | 195 | انتهت صلاحية الرمز أو أنه غير صحيح. أعد إرسال رمز جديد ثم أدخله. | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountAuth.ts | 198 | تجاوزت عدد المحاولات المسموح. انتظر قليلاً ثم أعد المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountAuth.ts | 201 | هذا الرقم مرتبط بحساب آخر. استخدم رقماً مختلفاً. | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountAuth.ts | 204 | كلمة المرور الحالية غير صحيحة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountAuth.ts | 207 | اختر كلمة مرور مختلفة عن كلمة المرور السابقة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountAuth.ts | 210 | كلمة المرور ضعيفة. استخدم ${MIN_PASSWORD_LENGTH} أحرف على الأقل. | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/accountAuth.ts | 213 | إرسال رمز SMS غير متمكّن في مشروع Supabase. فعّل مزوّد الرسائل في لوحة Supabase أولاً. | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountEmailChange.ts | 14 | أدخل بريدًا إلكترونيًا صحيحًا. | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountEmailChange.ts | 15 | هذا هو بريد حسابك الحالي. أدخل بريدًا مختلفًا. | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountEmailChange.ts | 16 | تعذر استخدام هذا البريد. جرّب بريدًا آخر. | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountEmailChange.ts | 18 | تجاوزت عدد المحاولات المسموح. انتظر قليلًا ثم أعد المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountEmailChange.ts | 20 | تعذر إرسال طلب تغيير البريد الآن. حاول مجددًا. | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountEmailChange.ts | 22 | أرسلنا رابط تأكيد إلى بريدك الحالي وإلى البريد الجديد. لن يتغيّر بريد الحساب قبل فتح الرابطين. | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountEmailChange.ts | 25 | انتهت صلاحية رابط تأكيد البريد أو استُخدم سابقاً. اطلب رابطاً جديداً. | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountLifecycle.ts | 18 | تم تعطيل الحساب مؤقتاً وإنهاء الجلسات الأخرى. سجّل الدخول مجدداً لإعادة تفعيله. | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountLifecycle.ts | 20 | تعذر تعطيل الحساب الآن. لم يتغيّر شيء؛ حاول مجددًا. | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountLifecycle.ts | 21 | تمت إعادة تفعيل الحساب. | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountLifecycle.ts | 22 | حذف | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountLifecycle.ts | 24 | تعذر حذف الحساب. لم يُحذف الحساب ولم تُحذف وسائطه؛ حاول مجددًا أو تواصل مع الدعم. | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountLifecycle.ts | 25 | تم حذف الحساب نهائياً وإدراج وسائطه في طابور الحذف. | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountLifecycle.ts | 83 | اكتب «${ACCOUNT_DELETE_CONFIRM_WORD}» للتأكيد. | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/accountMfa.ts | 17 | أكمل التحقق بخطوتين للمتابعة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountMfa.ts | 19 | التحقق بخطوتين مفعّل لكن لا يوجد عامل مؤكد. أعد تسجيل تطبيق المصادقة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountMfa.ts | 20 | الرمز غير صحيح أو انتهت صلاحيته. أدخل الرمز الحالي. | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountMfa.ts | 21 | تعذر الوصول إلى خدمة التحقق بخطوتين. حاول مجددًا. | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountMfa.ts | 22 | تم التحقق لكن تعذر تحديث الجلسة. أعد تحميل الصفحة ثم حاول مجددًا. | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountMfa.ts | 24 | فقدت جهاز المصادقة؟ لا توجد آلية استرداد تلقائية آمنة في التطبيق: تواصل مع الدعم لمراجعة الهوية قبل رفع الحظر. لا تُعطِّل الحماية بنفسك. | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountMfa.ts | 43 | تطبيق المصادقة | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountPhoneAlias.ts | 21 | رقم الهاتف غير صالح. أدخله محلياً (07XX XXX XXXX) أو بصيغة دولية تبدأ بـ +. | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountPhoneAlias.ts | 22 | هذا الرقم مستخدم في حساب آخر. استخدم رقماً مختلفاً. | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountPhoneAlias.ts | 24 | تعذر الوصول إلى رقم الدخول من الخادم. حاول بعد إعادة فتح التطبيق. | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountPhoneAlias.ts | 25 | رقم الهاتف أو كلمة المرور غير صحيحة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountPhoneAlias.ts | 26 | تجاوزت عدد المحاولات. انتظر قليلاً ثم أعد المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountSessions.ts | 15 | تعذر تحميل جلسات الحساب الآن. حاول مجددًا. | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountSessions.ts | 17 | تعذر تسجيل الخروج من الأجهزة الأخرى. حاول مجددًا. | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountSessions.ts | 19 | لا يمكن إبطال جلسة واحدة بعينها من هنا؛ تطبيق Supabase لا يوفر ذلك. الإجراء المتاح هو تسجيل الخروج من جميع الأجهزة الأخرى. | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountSessions.ts | 21 | تم تسجيل الخروج من جميع الأجهزة الأخرى، وجلستك الحالية ما زالت قائمة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountSessions.ts | 44 | جهاز غير معروف | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountSessions.ts | 56 | متصفح غير معروف | — | common | ثابت | الملف غير محوَّل |  |
| lib/accountSessions.ts | 70 | نظام غير معروف | — | common | ثابت | الملف غير محوَّل |  |
| lib/adRewardRules.ts | 19 | خدمة الربح المجاني غير متاحة حالياً. | — | common | ثابت | الملف غير محوَّل |  |
| lib/adRewardRules.ts | 20 | خدمة الإعلان غير متوفرة الآن. حاول لاحقاً. | — | common | ثابت | الملف غير محوَّل |  |
| lib/adRewardRules.ts | 21 | لم تُمنح موافقة الإعلانات بعد. اضبط خيارات الخصوصية ثم حاول. | — | common | ثابت | الملف غير محوَّل |  |
| lib/adRewardRules.ts | 26 | تعذّر التحقق من موافقة الإعلانات الآن. أعد المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/adRewardRules.ts | 27 | تعذّر تحميل الإعلان. لم تُضف أي عملات. | — | common | ثابت | الملف غير محوَّل |  |
| lib/adRewardRules.ts | 28 | لم يكتمل الإعلان. لم تُضف أي عملات. | — | common | ثابت | الملف غير محوَّل |  |
| lib/adRewardRules.ts | 29 | لم يصل تأكيد الخادم بعد. لا تُضاف عملات قبل التأكيد. | — | common | ثابت | الملف غير محوَّل |  |
| lib/adRewardRules.ts | 31 | تم تأكيد مكافأة هذه الجلسة مسبقاً. لم تُضف عملات جديدة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/adRewardRules.ts | 32 | يجب تسجيل الدخول للمشاركة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/adRewardRules.ts | 96 | حصلت على ${outcome.reward} عملات مجانية بعد تأكيد الخادم. | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/adRewardUi.ts | 25 | جارٍ التحقق من موافقة الإعلانات… | — | common | ثابت | الملف غير محوَّل |  |
| lib/adRewardUi.ts | 26 | جارٍ إنشاء جلسة المكافأة… | — | common | ثابت | الملف غير محوَّل |  |
| lib/adRewardUi.ts | 27 | جارٍ تحميل الإعلان… | — | common | ثابت | الملف غير محوَّل |  |
| lib/adRewardUi.ts | 28 | جارٍ عرض الإعلان… | — | common | ثابت | الملف غير محوَّل |  |
| lib/adRewardUi.ts | 29 | جارٍ التحقق من المكافأة بعد المشاهدة… | — | common | ثابت | الملف غير محوَّل |  |
| lib/adRewardUi.ts | 34 | جارٍ تجهيز الإعلان… | — | common | ثابت | الملف غير محوَّل |  |
| lib/adRewardUi.ts | 35 | جارٍ تجهيز الإعلان… | — | common | ثابت | الملف غير محوَّل |  |
| lib/ads/adDiagnosticSanitize.ts | 10 | [محجوب] | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/adFailureDiagnostics.ts | 252 | رفض الموافقة (قرار صريح) | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/adFailureDiagnostics.ts | 253 | فشل قراءة الموافقة/التهيئة (فشل مؤقت) | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/adFailureDiagnostics.ts | 254 | مهلة انتظار SDK | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/adFailureDiagnostics.ts | 255 | فشل SDK الأصلي | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/adFailureDiagnostics.ts | 256 | نجاح التحميل دون ظهور فعلي | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/adFailureDiagnostics.ts | 257 | لا مخزون | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/adFailureDiagnostics.ts | 258 | لا مزوّد/وحدة | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/adFailureDiagnostics.ts | 259 | أُلغي الطلب | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/adFailureDiagnostics.ts | 260 | خطأ | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/adFailureDiagnostics.ts | 291 | الموضع: ${diagnostic.placement} | — | ads | ديناميكي (template) | الملف غير محوَّل |  |
| lib/ads/adFailureDiagnostics.ts | 292 | المرحلة: ${diagnostic.stage} | — | ads | ديناميكي (template) | الملف غير محوَّل |  |
| lib/ads/adFailureDiagnostics.ts | 295 | السبب: ${FAILURE_REASON_LABELS[diagnostic.reason]} | — | ads | ديناميكي (template) | الملف غير محوَّل |  |
| lib/ads/adFailureDiagnostics.ts | 298 | مرحلة الموافقة: ${diagnostic.consentStage} | — | ads | ديناميكي (template) | الملف غير محوَّل |  |
| lib/ads/adFailureDiagnostics.ts | 304 | المحاولة: ${safe(diagnostic.attemptId, 40)} | — | ads | ديناميكي (template) | الملف غير محوَّل |  |
| lib/ads/adFailureDiagnostics.ts | 305 | العملية: ${safe(diagnostic.operation, 40)} | — | ads | ديناميكي (template) | الملف غير محوَّل |  |
| lib/ads/adFailureDiagnostics.ts | 306 | بدأت: ${diagnostic.startedAt} | — | ads | ديناميكي (template) | الملف غير محوَّل |  |
| lib/ads/adFailureDiagnostics.ts | 307 | المدة: ${diagnostic.elapsedMs}ms | — | ads | ديناميكي (template) | الملف غير محوَّل |  |
| lib/ads/adFailureDiagnostics.ts | 308 | النتيجة: ${safe(diagnostic.result, 20)} | — | ads | ديناميكي (template) | الملف غير محوَّل |  |
| lib/ads/adFailureDiagnostics.ts | 310 | العملية الأصلية معلّقة: ${diagnostic.nativePending ? 'نعم' : 'لا'} | — | ads | ديناميكي (template) | الملف غير محوَّل |  |
| lib/ads/adFailureDiagnostics.ts | 313 | حدث التحميل وصل: ${diagnostic.loadEventReceived ? 'نعم' : 'لا'} | — | ads | ديناميكي (template) | الملف غير محوَّل |  |
| lib/ads/adFailureDiagnostics.ts | 315 | غير متوفر | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/adFailureDiagnostics.ts | 316 | غير متوفر | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/adFailureDiagnostics.ts | 317 | غير متوفرة | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/adFailureDiagnostics.ts | 319 | الرمز: ${code} | — | ads | ديناميكي (template) | الملف غير محوَّل |  |
| lib/ads/adFailureDiagnostics.ts | 320 | النطاق: ${domain} | — | ads | ديناميكي (template) | الملف غير محوَّل |  |
| lib/ads/adFailureDiagnostics.ts | 321 | الرسالة: ${message} | — | ads | ديناميكي (template) | الملف غير محوَّل |  |
| lib/ads/adFailureDiagnostics.ts | 324 | الخطأ الخام: ${raw} | — | ads | ديناميكي (template) | الملف غير محوَّل |  |
| lib/ads/diagnostics.ts | 114 | الويب | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/diagnostics.ts | 146 | غير مدعومة على الويب | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/diagnostics.ts | 147 | Banner عمودي (GAM) | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/diagnostics.ts | 147 | Native (GAM في التدفق) | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/diagnostics.ts | 150 | غير مدعومة على الأجهزة | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/diagnostics.ts | 151 | Interstitial (ملء الشاشة) | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/diagnostics.ts | 153 | Banner متكيّف | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/diagnostics.ts | 256 | غير مدعومة | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/diagnostics.ts | 271 | مفعّل على ${platformLabel(diagnostic.platform)} — وحدة هذا الموضع مضبوطة | — | ads | ديناميكي (template) | الملف غير محوَّل |  |
| lib/ads/diagnostics.ts | 273 | موقوف — المفتاح العام أو مفتاح الموضع مغلق | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/diagnostics.ts | 276 | غير مدعوم على iOS في هذا الإصدار — Reels Native داخل التسلسل على Android وحده | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/diagnostics.ts | 279 | غير مدعوم على هذه المنصة — Reels Native داخل التسلسل | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/diagnostics.ts | 281 | غير مدعوم في هذا الإصدار | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/diagnostics.ts | 284 | وحدة غير مضبوطة — بلا معرّف شبكة/وحدة ويب | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/diagnostics.ts | 285 | وحدة غير مضبوطة — بلا معرّف وحدة AdMob | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/diagnostics.ts | 287 | إعداد ناقص — إعدادات الخادم لم تُقرأ | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/diagnostics.ts | 298 | مفعّل على الويب — شبكة GAM ووحدة البانر الأفقي 320×50 مضبوطتان | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/diagnostics.ts | 300 | مفعّل على ${platformLabel(diagnostic.platform)} — وحدة البانر الأصلية (Small 120) مضبوطة | — | ads | ديناميكي (template) | الملف غير محوَّل |  |
| lib/ads/diagnostics.ts | 303 | وحدة غير مضبوطة على الويب — بلا شبكة GAM أو بلا وحدة بانر ويب، ولا مساحة محجوزة | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/diagnostics.ts | 305 | وحدة غير مضبوطة على ${platformLabel(diagnostic.platform)} — بلا معرّف وحدة بانر، ولا مساحة محجوزة | — | ads | ديناميكي (template) | الملف غير محوَّل |  |
| lib/ads/diagnostics.ts | 307 | غير مدعوم — بانر وسم الشعبية على Android وiOS (AdMob) والويب (GAM) | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/nativeFeed.ts | 64 | [محجوب] | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/nativeFeed.ts | 87 | [محجوب] | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/nativeFeed.ts | 89 | [محجوب] | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/nativeFeed.ts | 93 | [محجوب] | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/nativeFeed.ts | 95 | [محجوب] | — | ads | ثابت | الملف غير محوَّل |  |
| lib/ads/popularityBanner.ts | 229 | بانر الشعبية: تعذّرت إزالة البانر — ستُعاد المحاولة في الإغلاق أو الفتح التالي. | — | ads | ثابت | الملف غير محوَّل |  |
| lib/apiBase.ts | 224 | العنوان ليس https | — | common | ثابت | الملف غير محوَّل |  |
| lib/apiBase.ts | 225 | العنوان غير صالح (بلا مضيف صالح) | — | common | ثابت | الملف غير محوَّل |  |
| lib/apiBase.ts | 226 | عنوان خدمة الـAPI غير مضبوط لهذا البناء: ${reason}.  | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/apiBase.ts | 227 | اضبط ${API_BASE_URL_ENV} على عنوان خدمة الـAPI (https فقط، بلا شرطة مائلة أخيرة)،  | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/apiBase.ts | 228 | أو أعد بناء التطبيق بالعنوان المؤكَّد. | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 25 | المنشورات | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 26 | الإعجاب | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 27 | التعليقات | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 28 | إعجاب التعليق | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 29 | تقييم التعليق | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 30 | المنشورات المحفوظة | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 31 | المنشورات المحفوظة | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 32 | إعادة النشر | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 33 | القصص | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 34 | إعجاب القصة | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 35 | الملف الشخصي | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 36 | الإشعارات | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 37 | الرسائل | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 38 | المتابعة | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 39 | طلبات المتابعة | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 43 | تحميل | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 44 | حفظ | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 45 | حفظ | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 46 | تعديل | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 47 | حذف | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 107 | تعذر إتمام العملية. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 138 | تعذر إتمام العملية. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 153 | بيانات ${table} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/appErrors.ts | 156 | فشل ${action} ${entity} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/appErrors.ts | 157 | تعذر ${action} ${entity}. حاول مرة أخرى. | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/appErrors.ts | 235 | فشل حذف الوسائط | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 237 | فشل تحميل الوسائط | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 239 | فشل رفع الوسائط | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 240 | فشل تنفيذ عملية التخزين (${method}) | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/appErrors.ts | 242 | تعذر حذف ملف الوسائط. | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 244 | تعذر رفع ملف الوسائط. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 245 | تعذر الوصول إلى ملف الوسائط. | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 301 | فشل تنفيذ الإجراء ${functionName} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/appErrors.ts | 302 | تعذر إتمام إجراء قاعدة البيانات. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 340 | فشل تشغيل ${functionName} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/appErrors.ts | 341 | تعذر إتمام العملية عن طريق الخدمة. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 366 | فشل التحقق من هوية المستخدم | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 366 | تعذر التحقق من هوية المستخدم. | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 367 | فشل استعادة جلسة المستخدم | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 367 | تعذر استعادة جلسة الحساب. | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 368 | فشل تسجيل الدخول | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 368 | تعذر تسجيل الدخول. تحقق من بيانات الحساب. | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 369 | فشل إنشاء الحساب | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 369 | تعذر إنشاء الحساب. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 370 | فشل تسجيل الخروج | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 370 | تعذر تسجيل الخروج بأمان. | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 371 | فشل تحديث الحساب | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 371 | تعذر تحديث بيانات الحساب. | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 372 | فشل إرسال رابط إعادة تعيين كلمة المرور | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 372 | تعذر إرسال رابط إعادة تعيين كلمة المرور. | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 373 | فشل التحقق من رمز الحساب | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 373 | تعذر التحقق من رمز الحساب. | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 374 | فشل تحديث جلسة المستخدم | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 374 | تعذر تحديث جلسة الحساب. | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 375 | فشل استعادة جلسة المستخدم | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 375 | تعذر استعادة جلسة الحساب. | — | common | ثابت | الملف غير محوَّل |  |
| lib/appErrors.ts | 386 | فشل تنفيذ مصادقة Supabase (${method}) | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/appErrors.ts | 387 | تعذر إتمام التحقق من الحساب. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| lib/appShared.ts | 21 | عضو جديد | — | common | ثابت | الملف غير محوَّل |  |
| lib/appShared.ts | 22 | عضو آني | — | common | ثابت | الملف غير محوَّل |  |
| lib/appShared.ts | 23 | مستخدم | — | common | ثابت | الملف غير محوَّل |  |
| lib/appShared.ts | 24 | مستخدم جديد | — | common | ثابت | الملف غير محوَّل |  |
| lib/appShared.ts | 25 | مستخدم آني | — | common | ثابت | الملف غير محوَّل |  |
| lib/authGate.ts | 46 | تعذر تحميل ملفك الشخصي، ولا يمكن فتح التطبيق قبل تحميله. تحقق من اتصالك ثم أعد المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/authGate.ts | 47 | إعادة المحاولة | — | common | ثابت | الملف غير محوَّل |  |
| lib/authGate.ts | 48 | تسجيل الخروج | — | common | ثابت | الملف غير محوَّل |  |
| lib/authGate.ts | 49 | جارٍ تحميل حسابك… | — | common | ثابت | الملف غير محوَّل |  |
| lib/callAudioRoute.ts | 144 | device.kind === 'audiooutput' && /(speaker\|loudspeaker\|مكبر)/i.test(device.label \|\| '')); | — | calls | ثابت (JSX) | الملف غير محوَّل |  |
| lib/chatVideo.ts | 83 | الملف المختار ليس فيديو. اختر مقطع فيديو من الجهاز. | — | common | ثابت | الملف غير محوَّل |  |
| lib/chatVideo.ts | 85 | تعذر قياس مدة المقطع. اختر مقطعاً آخر — لم يُرفع أي ملف (المدة إلزامية قبل الرفع وبعده). | — | common | ثابت | الملف غير محوَّل |  |
| lib/chatVideo.ts | 87 | مدة المقطع تتجاوز ${Math.round(CHAT_VIDEO_MAX_DURATION_MS / 1000)} ثانية. اختر مقطعاً أقصر — لم يُرفع أي ملف. | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/chatVideo.ts | 89 | حجم المقطع يتجاوز ${Math.round(CHAT_VIDEO_MAX_BYTES / 1000 / 1000)} ميغابايت. اختر مقطعاً أصغر — لم يُرفع أي ملف. | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/chatVideo.ts | 91 | تعذر الحفاظ على صوت المقطع أثناء الضغط. لم يُرفع فيديو صامت. جرّب مقطعاً آخر أو أعد المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/chatVideo.ts | 93 | تعذر التحقق من المسار الصوتي للمقطع بعد الضغط. لم يُرفع أي ملف — أعد المحاولة أو اختر مقطعاً آخر. | — | common | ثابت | الملف غير محوَّل |  |
| lib/chatVideo.ts | 95 | تعذر قراءة مدة المقطع أو أبعاده بعد الضغط. لم يُرفع أي ملف — أعد المحاولة أو اختر مقطعاً آخر. | — | common | ثابت | الملف غير محوَّل |  |
| lib/chatVideo.ts | 97 | تعذر ضغط المقطع على هذا الجهاز${detail ?  | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/chatVideo.ts | 97 |  : ''}. لم يُرفع الملف الأصلي بصمت — جرّب مقطعاً أقصر أو متصفحاً حديثاً. | — | common | ثابت | الملف غير محوَّل |  |
| lib/chatVideo.ts | 163 | fps غير مقاس | — | common | ثابت | الملف غير محوَّل |  |
| lib/chatVideo.ts | 164 | فيديو المحادثة: ${metrics.originalBytes}→${metrics.finalBytes}B  | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/chatVideo.ts | 165 | (${metrics.savingPct}% توفير) في ${metrics.processingMs}ms —  | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/chatVideo.ts | 166 | ${metrics.width}×${metrics.height}@${fps}،  | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/chatVideo.ts | 167 | الصوت ${metrics.hasAudioBefore ? 'موجود' : 'غائب'}→${metrics.hasAudioAfter ? 'موجود' : 'غائب'} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/chatVideo.ts | 177 | أنت: أرسلت فيديو | — | common | ثابت | الملف غير محوَّل |  |
| lib/chatVideo.ts | 177 | أرسل فيديو | — | common | ثابت | الملف غير محوَّل |  |
| lib/chatVideo.ts | 182 | فيديو | — | common | ثابت | الملف غير محوَّل |  |
| lib/chatVideoCompression.ts | 63 | المسار الصوتي | — | common | ثابت | الملف غير محوَّل |  |
| lib/chatVideoCompression.ts | 65 | يتجاوز | — | common | ثابت | الملف غير محوَّل |  |
| lib/chatVideoCompression.ts | 91 | [messages] تعذر إنشاء صورة غلاف للفيديو: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/chatVideoSend.ts | 118 | تعذر تجهيز الفيديو — لم يُرفع أي ملف. | — | common | ثابت | الملف غير محوَّل |  |
| lib/chatVideoSend.ts | 174 | [messages] تعذر رفع صورة غلاف الفيديو: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/chatVideoSend.ts | 209 | تعذر تجهيز الفيديو — لم يُرفع أي ملف. | — | common | ثابت | الملف غير محوَّل |  |
| lib/deviceTokens.ts | 42 | متصفح | — | common | ثابت | الملف غير محوَّل |  |
| lib/deviceTokens.ts | 101 | لم يُصدر Firebase رمزاً لهذا الجهاز. | — | common | ثابت | الملف غير محوَّل |  |
| lib/deviceTokens.ts | 102 | رمز الجهاز غير صالح. | — | common | ثابت | الملف غير محوَّل |  |
| lib/deviceTokens.ts | 104 | منصة الجهاز غير معروفة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/deviceTokens.ts | 106 | مزوّد الإشعارات غير معروف. | — | common | ثابت | الملف غير محوَّل |  |
| lib/errorRedaction.ts | 12 | [محذوف] | — | common | ثابت | الملف غير محوَّل |  |
| lib/fontPreferences.ts | 32 | آني | — | common | ثابت | الملف غير محوَّل |  |
| lib/fontPreferences.ts | 38 | آني | — | common | ثابت | الملف غير محوَّل |  |
| lib/fontPreferences.ts | 44 | آني | — | common | ثابت | الملف غير محوَّل |  |
| lib/fontPreferences.ts | 50 | آني | — | common | ثابت | الملف غير محوَّل |  |
| lib/fontPreferences.ts | 56 | آني | — | common | ثابت | الملف غير محوَّل |  |
| lib/fontPreferences.ts | 62 | آني | — | common | ثابت | الملف غير محوَّل |  |
| lib/fontPreferences.ts | 68 | آني | — | common | ثابت | الملف غير محوَّل |  |
| lib/fontPreferences.ts | 74 | آني | — | common | ثابت | الملف غير محوَّل |  |
| lib/fontPreferences.ts | 80 | آني | — | common | ثابت | الملف غير محوَّل |  |
| lib/fontPreferences.ts | 86 | آني | — | common | ثابت | الملف غير محوَّل |  |
| lib/fontPreferences.ts | 92 | آني | — | common | ثابت | الملف غير محوَّل |  |
| lib/fontPreferences.ts | 98 | آني | — | common | ثابت | الملف غير محوَّل |  |
| lib/fontPreferences.ts | 104 | آني | — | common | ثابت | الملف غير محوَّل |  |
| lib/fontPreferences.ts | 351 | آني | — | common | ثابت | الملف غير محوَّل |  |
| lib/gifts.ts | 120 | فشل إرسال الهدية. | — | gifts | ثابت | الملف غير محوَّل |  |
| lib/gifts.ts | 125 | تعذّر تأكيد الإرسال. أعد المحاولة. | — | gifts | ثابت | الملف غير محوَّل |  |
| lib/gifts.ts | 131 | استجابة غير صالحة من الخادم. أعد المحاولة. | — | gifts | ثابت | الملف غير محوَّل |  |
| lib/gifts.ts | 186 | [gifts] تعذر جلب الشعبية: | — | gifts | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/gifts.ts | 212 | [gifts] تعذر جلب أرصدة المحفظة: | — | gifts | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/gifts.ts | 250 | [gifts] تعذر جلب رصيد العرض: | — | gifts | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/gifts.ts | 278 | [gifts] تعذر جلب كتالوج الهدايا: | — | gifts | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/gifts.ts | 311 | [gifts] تعذر جلب الهدايا المستلمة: | — | gifts | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/gifts.ts | 387 | [gifts] تعذر جلب الهدية المميزة: | — | gifts | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/gifts.ts | 406 | [gifts] تعذر جلب رسم الهدية المميزة: | — | gifts | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/gifts.ts | 411 | [gifts] تعذر جلب رسم الهدية المميزة: | — | gifts | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/gifts.ts | 422 | [gifts] تعذر جلب الهدية المميزة: | — | gifts | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/gifts.ts | 436 | لا يمكن إهداء نفسك. | — | gifts | ثابت | الملف غير محوَّل |  |
| lib/gifts.ts | 440 | اتصال قاعدة البيانات غير متاح. | — | gifts | ثابت | الملف غير محوَّل |  |
| lib/gifts.ts | 461 | تعذّر الاتصال بالخادم. أعد المحاولة. | — | gifts | ثابت | الملف غير محوَّل |  |
| lib/gifts.ts | 507 | خدمة شحن الرصيد غير متاحة حالياً. يرجى الانتظار حتى اكتمال تكامل مزود الدفع. | — | gifts | ثابت | الملف غير محوَّل |  |
| lib/globalErrorStore.ts | 73 | غير مصنَّف | — | common | ثابت | الملف غير محوَّل |  |
| lib/globalErrorStore.ts | 102 | خطأ غير مُعرَّف | — | common | ثابت | الملف غير محوَّل |  |
| lib/globalErrorStore.ts | 125 | return [...errors].reverse(); // الأحدث أولاً | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/globalErrorStore.ts | 171 | تقرير أخطاء آني الشامل — كامل | — | common | ثابت | الملف غير محوَّل |  |
| lib/globalErrorStore.ts | 172 | ختم الواجهة: ${clientStamp} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/globalErrorStore.ts | 173 | إصدار الخادم: ${serverVersion \|\| 'غير معروف'} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/globalErrorStore.ts | 174 | عدد الأخطاء المسجلة: ${errors.length} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/globalErrorStore.ts | 177 | الوقت: ${new Date(entry.at).toLocaleString('ar')} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/globalErrorStore.ts | 178 | الشاشة: ${entry.screen} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/globalErrorStore.ts | 179 | الهدف: ${entry.target} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/globalErrorStore.ts | 180 | الرمز: ${entry.code} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/globalErrorStore.ts | 181 | الرسالة: ${entry.message} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/globalErrorStore.ts | 182 | التفاصيل: ${entry.details} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/globalErrorStore.ts | 183 | التلميح: ${entry.hint} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/globalErrorStore.ts | 185 | لا توجد أخطاء مسجلة في هذه الجلسة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/globalErrorStore.ts | 187 | المتصفح: ${navigator.userAgent.slice(0, 160)} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/globalErrorStore.ts | 217 | خطأ خارجي (سكربت خارجي عبر المصادر — غير معطِّل) | — | common | ثابت | الملف غير محوَّل |  |
| lib/globalErrorStore.ts | 218 | خطأ غير معالج في التطبيق | — | common | ثابت | الملف غير محوَّل |  |
| lib/globalErrorStore.ts | 219 | (داخلي) | — | common | ثابت | الملف غير محوَّل |  |
| lib/globalErrorStore.ts | 222 | Script error. (مُجهَّل المصدر — لا تفاصيل متاحة له من المتصفح) | — | common | ثابت | الملف غير محوَّل |  |
| lib/globalErrorStore.ts | 228 | عملية غير مكتملة (Promise) | — | common | ثابت | الملف غير محوَّل |  |
| lib/globalErrorStore.ts | 229 | (داخلي) | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/commentInsert.ts | 26 | الاتصال بقاعدة البيانات غير متاح | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/commentInsert.ts | 47 | لم يُعَد صف التعليق بعد الحفظ | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/commentWrites.ts | 18 | لا يمكن نشر التعليق دون الاتصال بقاعدة البيانات | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/commentWrites.ts | 31 | تم نشر التعليق | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/commentWrites.ts | 34 | [comments] خطأ أثناء نشر التعليق: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/interactions/commentWrites.ts | 35 | تعذر نشر التعليق، حاول مرة أخرى | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/commentWrites.ts | 49 | لا يمكن حذف التعليق دون الاتصال بقاعدة البيانات | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/commentWrites.ts | 65 | تعذر حذف التعليق | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/commentWrites.ts | 69 | تم حذف التعليق | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/commentWrites.ts | 72 | تعذر حذف التعليق | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/comments.ts | 43 | الاتصال بقاعدة البيانات غير متاح | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/comments.ts | 53 | [comments] فشل جلب التعليقات: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/interactions/comments.ts | 58 | تعذر قراءة التعليقات | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/comments.ts | 209 | الاتصال بقاعدة البيانات غير متاح | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/comments.ts | 249 | الاتصال بقاعدة البيانات غير متاح | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/comments.ts | 285 | الاتصال بقاعدة البيانات غير متاح | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/comments.ts | 289 | اختر ملف صورة صالحًا | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/comments.ts | 293 | حجم الصورة يجب ألا يتجاوز 10 ميغابايت | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/comments.ts | 336 | الاتصال بقاعدة البيانات غير متاح | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/comments.ts | 352 | [comments] فشل تحميل التعليقات: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/interactions/comments.ts | 353 | تعذر تحميل التعليقات | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/comments.ts | 367 | [comments] خطأ أثناء تحميل التعليقات: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/interactions/comments.ts | 368 | تعذر تحميل التعليقات | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/comments.ts | 435 | [comments] تعذر تحديث بيانات التعليق الجديد: | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/comments.ts | 464 | [comments] Realtime channel ${status} — ستتم إعادة الاشتراك تلقائياً. | — | common | ديناميكي (template) | الملف غير محوَّل | سجل تقني (console) |
| lib/interactions/hydration.ts | 65 | [comments] تعذر جلب الملفات الشخصية: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/interactions/hydration.ts | 73 | [comments] فشل طلب الملفات الشخصية: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/interactions/mutations.ts | 40 | تعذر حفظ الإعجاب، تحقق من الاتصال وحاول مجدداً | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/mutations.ts | 51 | تعذر حفظ الإعجاب، تحقق من الاتصال وحاول مجدداً | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/mutations.ts | 80 | تم الحفظ على هذا الجهاز فقط (قاعدة البيانات غير مهيأة) | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/mutations.ts | 106 | تم حفظ المنشور على هذا الجهاز. | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/mutations.ts | 111 | تعذر حفظ المنشور، حاول مرة أخرى | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/mutations.ts | 117 | تم حفظ المنشور في المحفوظات | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/mutations.ts | 117 | تمت إزالة المنشور من المحفوظات | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/mutations.ts | 152 | تعذر إعادة النشر: لا يوجد اتصال بقاعدة البيانات | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/mutations.ts | 161 | [reposts] فشل حفظ إعادة النشر | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/interactions/mutations.ts | 184 | تعذر حفظ إعادة النشر: جدول reposts غير موجود في قاعدة البيانات. طبّق ترحيلات التفاعلات. | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/mutations.ts | 186 | تعذر حفظ إعادة النشر: لا تملك صلاحية كتابة سجل إعادة النشر. | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/mutations.ts | 187 | تعذر حفظ إعادة النشر في قاعدة البيانات، حاول مرة أخرى | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/mutations.ts | 198 | تمت إعادة نشر المنشور | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/mutations.ts | 198 | تمت إزالة إعادة النشر | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/mutations.ts | 231 | منشور ${displayName(post.author)} على آني | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/interactions/mutations.ts | 272 | تعذر حفظ عدّاد المشاركة، حاول مرة أخرى | — | common | ثابت | الملف غير محوَّل |  |
| lib/interactions/saved.ts | 85 | تعذر تحميل المحفوظات | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaAccess.ts | 755 | [media] عنوان خدمة الـAPI غير مضبوط لهذا البناء | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaAccess.ts | 809 | [media] استجابة توقيع ImageKit بلا رابط | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaAccess.ts | 816 | [media] تعذر توقيع رابط ImageKit | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaAccess.ts | 827 | [media] فشل طلب توقيع ImageKit | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaAccess.ts | 973 | [media] تعذر توقيع رابط التخزين | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/mediaDiagnostics.ts | 29 | الرفع إلى ImageKit | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 30 | الرفع إلى ImageKit (مسار بديل عبر الخادم) | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 31 | جلب توقيع ImageKit | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 32 | الحفظ في قاعدة البيانات (نشر القصة) | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 33 | فشل نشر القصة (من كود النشر) | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 34 | سجل الرفع (media_upload_ledger) | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 35 | عملية شبكة أخرى | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 101 | خطأ شبكي: ${String((uploadResponse as { error?: unknown }).error \|\| '')} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 121 | خطأ شبكي: ${String((authResponse as { error?: unknown }).error \|\| '')} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 180 | الرفع إلى ImageKit | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 181 | جلب توقيع ImageKit | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 182 | الحفظ في قاعدة البيانات (نشر القصة) | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 183 | سجل الرفع (media_upload_ledger) | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 184 | عملية شبكة أخرى | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 197 | غير رقمي ("${value.slice(0, 24)}") — ImageKit يتوقع ثوانٍ unix | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 199 | 10 خانات (ثوانٍ unix) — صحيح | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 200 | 13 خانة (مللي ثانية!) — ImageKit يتوقع ثوانٍ (10 خانات) | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 201 | ${value.length} خانة — ImageKit يتوقع ثوانٍ unix (10 خانات) | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 271 | ${trimmed.slice(0, RAW_RESPONSE_MAX_CHARS)}… (مقصوص) | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 324 | جلب توقيع ImageKit | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 329 | الوسائط — ${stage} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 331 | HTTP ${event.httpStatus ?? '؟'} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 466 | const status = this.status; // 0 عند فشل الشبكة | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 481 | فشل شبكي (لا استجابة من الخادم) | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 495 | جلب توقيع ImageKit | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 516 | (داخلي) | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 531 | نشر القصص — ${stage === 'فشل نشر القصة (من كود النشر)' ? 'المرحلة غير محددة' : stage} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 533 | HTTP ${httpStatus ?? '؟'} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 541 | if (/فشل رفع الوسائط/.test(details.rawResponse \|\| '')) { | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 543 | فشل نشر القصة (من كود النشر) | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 544 | الرفع إلى ImageKit | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 546 | } else if (/فشل الرفع عبر الخادم/.test(details.rawResponse \|\| '')) { | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 548 | فشل نشر القصة (من كود النشر) | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 549 | الرفع إلى ImageKit (مسار بديل عبر الخادم) | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 551 | } else if (/تعذر تجهيز توقيع/.test(details.rawResponse \|\| '')) { | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 553 | فشل نشر القصة (من كود النشر) | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 554 | جلب توقيع ImageKit | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 560 | فشل نشر القصة (من كود النشر) | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 561 | الحفظ في قاعدة البيانات (نشر القصة) | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 584 | الحفظ في قاعدة البيانات (نشر القصة) | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 587 | فشل شبكي (لا استجابة) | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 591 | غير معروف | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 592 | ${bytes} بايت | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 593 | ${(bytes / 1024).toFixed(1)} كيلوبايت | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 594 | ${(bytes / (1024 * 1024)).toFixed(2)} ميغابايت | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 600 | جلب توقيع ImageKit | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 611 |  : 'فارغ/مفقود!'} | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 612 |  : 'فارغ/مفقود!'} | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 613 |  : 'فارغ/مفقود!'} | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 614 |  : 'فارغ/مفقود!'} | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 616 | الملف: ${params.fileType \|\| 'نوع غير معروف'} — ${describeBytes(params.fileSizeBytes)}${params.fileName ?  | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 624 | تشخيص وسائط آني — تقرير خطأ | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 625 | ختم البناء: ${MEDIA_DIAGNOSTICS_BUILD_STAMP} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 626 | الوقت: ${new Date(event.at).toLocaleString('ar')} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 627 | المرحلة: [${event.stage}] | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 628 | الرابط: ${event.endpoint} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 629 | الطريقة: ${event.method} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 630 | كود الحالة: ${describeHttpStatusLabel(event)} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 631 | خطأ الشبكة: ${event.networkError} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 632 | الرسالة الخام:\n${event.rawResponse} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 635 | معاملات هذا الطلب: | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 640 | آخر جلب توقيع (${Math.round((event.at - authEvent.at) / 1000)} ثانية قبل الفشل): | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 641 |  كود الحالة: ${describeHttpStatusLabel(authEvent)} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/mediaDiagnostics.ts | 645 | المتصفح: ${navigator.userAgent.slice(0, 160)} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/mediaFailure.ts | 11 | تعذّر تحميل الوسائط | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaFailure.ts | 14 | اضغط لإعادة المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/mediaProbe.ts | 312 | [media] فشل تحميل صورة | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/messagesConversationMembership.ts | 62 | '42883', // undefined_function — الدالة غير مثبتة | — | messages | ثابت (JSX) | الملف غير محوَّل |  |
| lib/messagesConversationMembership.ts | 67 | 'PGRST202', // الدالة غير موجودة في schema cache | — | messages | ثابت (JSX) | الملف غير محوَّل |  |
| lib/messagesConversationMembership.ts | 68 | 'PGRST203', // توقيع غامض | — | messages | ثابت (JSX) | الملف غير محوَّل |  |
| lib/messagesConversationMembership.ts | 85 | 'PGRST000', // تعذر الاتصال بقاعدة البيانات | — | messages | ثابت (JSX) | الملف غير محوَّل |  |
| lib/messagesConversationMembership.ts | 88 | 'PGRST003', // انتهت مهلة الحصول على اتصال | — | messages | ثابت (JSX) | الملف غير محوَّل |  |
| lib/messagesConversationMembership.ts | 352 | [messages] تعذر تجهيز عضوية المحادثة قبل الاشتراك في قناتها. | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/messagesPartnerSuspension.ts | 16 | هذا الحساب معطّل | — | messages | ثابت | الملف غير محوَّل |  |
| lib/messagesRealtimeEvents.ts | 67 | [messages] تعذر تطبيق حدث Realtime داخلي: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/messagesReportTarget.ts | 21 | الرسالة لم تعد متاحة لهذا الحساب. حدّث المحادثة وحاول مرة أخرى. | — | messages | ثابت | الملف غير محوَّل |  |
| lib/messagesReportTarget.ts | 24 | لا يمكن الإبلاغ عن رسائلك. اختر رسالة واردة من الطرف الآخر. | — | messages | ثابت | الملف غير محوَّل |  |
| lib/messagesReportTarget.ts | 28 | تعذر الإرسال: دالة الإبلاغ عن الرسائل غير موجودة في قاعدة البيانات. طبّق تحديث تفاعلات الرسائل. | — | messages | ثابت | الملف غير محوَّل |  |
| lib/messagesReportTarget.ts | 31 | تعذر إرسال البلاغ. تحقق من الاتصال وحاول مرة أخرى. | — | messages | ثابت | الملف غير محوَّل |  |
| lib/messagesVoiceServer.ts | 70 | [messages] عنوان خدمة الـAPI غير مضبوط لهذا البناء: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/messagesVoiceServer.ts | 87 | [messages] تعذر الوصول إلى خدمة تحويل الصوت: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/messagesVoiceServer.ts | 94 | [messages] رفض الخادم تحويل الرسالة الصوتية: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/messagesVoiceServer.ts | 105 | [messages] خدمة تحويل الصوت لا تُعيد JSON — المسار غير منشور على هذا المضيف  | — | messages | ثابت | الملف غير محوَّل |  |
| lib/messagesVoiceServer.ts | 106 | أو /api غير موجّه إلى خدمة الـAPI. أضف API_PROXY_TARGET في إعدادات نشر الواجهة (Netlify). | — | messages | ثابت | الملف غير محوَّل |  |
| lib/messagesVoiceServer.ts | 112 | [messages] خدمة تحويل الصوت أعادت فشلاً: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/messagesVoiceServer.ts | 116 | [messages] رابط صوت غير موثوق من الخادم. | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/messagesVoiceServer.ts | 232 | [messages] رابط تحويل غير موثوق من الخادم — يُرفض. | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/messagesVoiceServer.ts | 238 | [messages] تعذر التحويل على الخادم والتسجيل ليس M4A صالحاً — لن يُرسل خاماً. | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/messagesVoiceServer.ts | 247 | [messages] فشل التحويل الخادمي ولم يُنتج الرفع المباشر رابطاً موثوقاً. | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/mfaGateController.ts | 69 | تعذر التحقق من حالة الحماية. أعد تحميل التطبيق، وإذا تكرر فسجّل الخروج وادخل مجددًا. | — | common | ثابت | الملف غير محوَّل |  |
| lib/mfaGateReader.ts | 68 | تطبيق المصادقة | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocation.ts | 17 | \| 'requesting' // يُطلب إذن الموقع من النظام | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/nearbyLocation.ts | 18 | \| 'locating' // جاري الحصول على الإحداثيات | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/nearbyLocation.ts | 19 | \| 'located' // الموقع محدد ومحفوظ | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/nearbyLocation.ts | 20 | \| 'failed' // تعذر تحديد الموقع (غPS/شبكة) | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/nearbyLocation.ts | 21 | \| 'denied'; // رفض المستخدم الإذن | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/nearbyLocation.ts | 112 |  Geolocation غير مدعوم في هذا المتصفح/النظام. | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocation.ts | 126 | تعذر تحديد الموقع. | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocation.ts | 129 | تم رفض إذن الوصول إلى الموقع. | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocation.ts | 132 | الموقع غير متاح حالياً. | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocation.ts | 135 | انتهت مهلة تحديد الموقع. | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocation.ts | 158 | إعدادات الاتصال بقاعدة البيانات غير مكتملة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocation.ts | 167 | فشل حفظ الموقع. | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocation.ts | 196 | فشل حفظ مفتاح الظهور. | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocation.ts | 200 | لم يؤكد الخادم حفظ مفتاح الظهور. | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocation.ts | 203 | لم يطابق الخادم قيمة مفتاح الظهور المطلوبة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocation.ts | 217 | إعدادات الاتصال بقاعدة البيانات غير مكتملة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocation.ts | 219 | تعذر تحديد الحساب. | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocation.ts | 293 | إعدادات الاتصال بقاعدة البيانات غير مكتملة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocation.ts | 301 | فشل قراءة الموقع. | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocation.ts | 328 | إعدادات الاتصال بقاعدة البيانات غير مكتملة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocation.ts | 335 | فشل تحديد المنطقة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocation.ts | 374 | إعدادات الاتصال بقاعدة البيانات غير مكتملة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocation.ts | 383 | فشل تحميل الأشخاص القريبين. | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocation.ts | 424 | إعدادات الاتصال بقاعدة البيانات غير مكتملة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocation.ts | 431 | فشل تحميل المحافظات. | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocation.ts | 448 | إعدادات الاتصال بقاعدة البيانات غير مكتملة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocation.ts | 456 | فشل تحميل الأقضية. | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocation.ts | 473 | إعدادات الاتصال بقاعدة البيانات غير مكتملة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocation.ts | 481 | فشل تحميل النواحي. | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocationFlow.ts | 13 | السماح بتحديد موقعي | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocationFlow.ts | 14 | إعادة المحاولة | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocationFlow.ts | 17 | تم رفض إذن الموقع. اسمح بالوصول إلى الموقع من إعدادات المتصفح أو النظام ثم أعد المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocationFlow.ts | 19 | خدمة الموقع في الهاتف متوقفة. فعّلها من إعدادات الموقع أو اختر منطقتك يدوياً. | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocationFlow.ts | 21 | الموقع غير متاح حالياً. تأكد من تشغيل GPS ثم أعد المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocationFlow.ts | 23 | انتهت مهلة تحديد الموقع. تأكد من تشغيل GPS ثم أعد المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocationFlow.ts | 25 | تعذر حفظ موقعك في حسابك. تحقق من الاتصال ثم أعد المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocationFlow.ts | 27 | تعذر تحديد موقعك. أعد المحاولة أو اختر منطقتك يدوياً. | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocationFlow.ts | 36 | if (/رفض\|denied\|permission/i.test(text)) return LOCATION_DENIED_MESSAGE; | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/nearbyLocationFlow.ts | 37 | if (/مهلة\|timeout/i.test(text)) return LOCATION_TIMEOUT_MESSAGE; | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/nearbyLocationFlow.ts | 38 | if (/غير متاح\|unavailable/i.test(text)) return LOCATION_UNAVAILABLE_MESSAGE; | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/nearbyLocationPolicy.ts | 247 | الأقضية | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocationPolicy.ts | 247 | المحافظات | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocationPolicy.ts | 252 | كل ${view.governorate.nameAr} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/nearbyLocationPolicy.ts | 297 | ا | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocationPolicy.ts | 298 | ي | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocationPolicy.ts | 299 | و | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocationPolicy.ts | 300 | ي | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocationPolicy.ts | 301 | ه | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocationPolicy.ts | 325 | ٠ | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocationPolicy.ts | 325 | ١ | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocationPolicy.ts | 325 | ٢ | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocationPolicy.ts | 325 | ٣ | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocationPolicy.ts | 325 | ٤ | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocationPolicy.ts | 325 | ٥ | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocationPolicy.ts | 325 | ٦ | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocationPolicy.ts | 325 | ٧ | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocationPolicy.ts | 325 | ٨ | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocationPolicy.ts | 325 | ٩ | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocationPolicy.ts | 334 | لا أحد | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocationPolicy.ts | 335 | شخص واحد | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocationPolicy.ts | 336 | شخصان | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocationPolicy.ts | 337 | ${toArabicDigits(count)} أشخاص | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/nearbyLocationPolicy.ts | 338 | ${toArabicDigits(count)} شخصاً | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/nearbyLocationPolicy.ts | 348 | هذا المتصفح لا يدعم تحديد الموقع. اختر منطقتك يدوياً. | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocationPolicy.ts | 349 | جارٍ تحديد موقعك… | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocationPolicy.ts | 360 | تعذر تحديد موقعك. اختر منطقتك يدوياً. | — | common | ثابت | الملف غير محوَّل |  |
| lib/nearbyLocationPolicy.ts | 364 | جارٍ تجهيز الموقع… | — | common | ثابت | الملف غير محوَّل |  |
| lib/notificationCopy.ts | 11 | أعجب بمنشورك | — | notifications | ثابت | الملف غير محوَّل |  |
| lib/notificationCopy.ts | 12 | أعجب بمنشورك | — | notifications | ثابت | الملف غير محوَّل |  |
| lib/notificationCopy.ts | 13 | أعجب بقصتك | — | notifications | ثابت | الملف غير محوَّل |  |
| lib/notificationCopy.ts | 14 | علّق على منشورك | — | notifications | ثابت | الملف غير محوَّل |  |
| lib/notificationCopy.ts | 15 | رد على تعليقك | — | notifications | ثابت | الملف غير محوَّل |  |
| lib/notificationCopy.ts | 16 | أشار إليك | — | notifications | ثابت | الملف غير محوَّل |  |
| lib/notificationCopy.ts | 17 | أعاد نشر منشورك | — | notifications | ثابت | الملف غير محوَّل |  |
| lib/notificationCopy.ts | 18 | بدأ بمتابعتك | — | notifications | ثابت | الملف غير محوَّل |  |
| lib/notificationCopy.ts | 19 | بدأ بمتابعتك | — | notifications | ثابت | الملف غير محوَّل |  |
| lib/notificationCopy.ts | 20 | بدأ بمتابعتك | — | notifications | ثابت | الملف غير محوَّل |  |
| lib/notificationCopy.ts | 21 | بدأ بمتابعتك | — | notifications | ثابت | الملف غير محوَّل |  |
| lib/notificationCopy.ts | 22 | أرسل إليك طلب متابعة | — | notifications | ثابت | الملف غير محوَّل |  |
| lib/notificationCopy.ts | 23 | وافق على طلب متابعتك | — | notifications | ثابت | الملف غير محوَّل |  |
| lib/notificationCopy.ts | 24 | رد على قصتك | — | notifications | ثابت | الملف غير محوَّل |  |
| lib/notificationCopy.ts | 25 | أشار إليك في قصته | — | notifications | ثابت | الملف غير محوَّل |  |
| lib/notificationCopy.ts | 26 | شاهد قصتك | — | notifications | ثابت | الملف غير محوَّل |  |
| lib/notificationCopy.ts | 27 | أرسل إليك رسالة | — | notifications | ثابت | الملف غير محوَّل |  |
| lib/notificationCopy.ts | 28 | أرسل إليك رسالة | — | notifications | ثابت | الملف غير محوَّل |  |
| lib/notificationCopy.ts | 29 | اتصل بك | — | notifications | ثابت | الملف غير محوَّل |  |
| lib/notificationCopy.ts | 30 | اتصل بك | — | notifications | ثابت | الملف غير محوَّل |  |
| lib/notificationCopy.ts | 54 | أعجب بتعليقك | — | notifications | ثابت | الملف غير محوَّل |  |
| lib/notificationCopy.ts | 56 | نشاط جديد على حسابك | — | notifications | ثابت | الملف غير محوَّل |  |
| lib/oauthNativeCore.ts | 64 | أُلغي تسجيل الدخول عبر Google. يمكنك المحاولة مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| lib/oauthNativeCore.ts | 66 | تعذر المتابعة باستخدام Google. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| lib/oauthNativeCore.ts | 70 | عملية دخول Google قيد التنفيذ. | — | common | ثابت | الملف غير محوَّل |  |
| lib/oauthNativeCore.ts | 71 | تعذر بدء تسجيل الدخول عبر Google. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| lib/oauthNativeCore.ts | 72 | تعذر بدء تسجيل الدخول عبر Google. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| lib/oauthNativeCore.ts | 73 | تعذر فتح نافذة Google. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| lib/oauthNativeCore.ts | 74 | انتهت صلاحية طلب الدخول. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| lib/oauthNativeCore.ts | 75 | لم تُنشأ الجلسة بعد الدخول. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| lib/oauthNativeCore.ts | 76 | لم تُمنح صلاحية الدخول إلى Google. | — | common | ثابت | الملف غير محوَّل |  |
| lib/oauthNativeCore.ts | 77 | لم يصل رمز الدخول من Google. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| lib/oauthNativeCore.ts | 78 | رابط العودة من Google غير صالح. | — | common | ثابت | الملف غير محوَّل |  |
| lib/oauthRedirect.ts | 27 | تعذر تحديد عنوان الموقع لإكمال تسجيل الدخول. افتح الموقع من رابطه المنشور. | — | common | ثابت | الملف غير محوَّل |  |
| lib/oauthRedirect.ts | 28 | تسجيل الدخول عبر Google يتطلب اتصالاً آمناً (HTTPS). | — | common | ثابت | الملف غير محوَّل |  |
| lib/oauthRedirect.ts | 30 | عنوان هذا الموقع غير مسموح لتسجيل الدخول عبر Google. أضفه إلى Redirect URLs في إعدادات المصادقة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/oauthRedirect.ts | 32 | لا يمكن تسجيل الدخول عبر Google من عنوان محلي في نسخة الإنتاج. افتح الموقع المنشور. | — | common | ثابت | الملف غير محوَّل |  |
| lib/oauthRedirect.ts | 141 | أُلغي تسجيل الدخول عبر Google. يمكنك المحاولة مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| lib/oauthRedirect.ts | 142 | تعذر إكمال تسجيل الدخول عبر Google. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| lib/oauthRedirect.ts | 143 | خدمة Google غير متاحة الآن. حاول بعد قليل. | — | common | ثابت | الملف غير محوَّل |  |
| lib/oauthRedirect.ts | 144 | طلب الدخول غير صالح. ابدأ تسجيل الدخول من جديد. | — | common | ثابت | الملف غير محوَّل |  |
| lib/oauthRedirect.ts | 145 | تسجيل الدخول عبر Google غير مسموح لهذا العنوان. راجع Redirect URLs في إعدادات المصادقة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/oauthRedirect.ts | 151 | تعذر إكمال تسجيل الدخول عبر Google. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| lib/onboarding.ts | 107 | [onboarding] تعذر قراءة حالة إكمال التسجيل: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/onboarding.ts | 114 | [onboarding] فشل طلب حالة إكمال التسجيل: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/onboardingPassword.ts | 25 | اختر كلمة مرور من ${MIN_PASSWORD_LENGTH} أحرف على الأقل. | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/onboardingPassword.ts | 26 | تعذر تأكيد جلستك الحالية. لم تتغير كلمة المرور ولم تُحفظ بياناتك. أعد المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/onboardingPassword.ts | 27 | تعذر تعيين كلمة المرور. أعد المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/phoneLoginSession.ts | 19 | أكمل تحقق الأمان (CAPTCHA) ثم أعد المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/phoneLoginSession.ts | 20 | تعذر التحقق من الجلسة بعد الدخول. أعد المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/postControls.ts | 37 | تم الحفظ على هذا الجهاز فقط. طبّق ملف الترحيل supabase/migrations/20261028000000_post_controls.sql لتفعيل الحفظ في قاعدة البيانات. | — | common | ثابت | الملف غير محوَّل |  |
| lib/postControls.ts | 395 | [postControls] تعذر تحويل الصوت إلى M4A — سيُرفع الأصل ضمن حد الحجم: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/postControls.ts | 418 | مقطع صوتي | — | common | ثابت | الملف غير محوَّل |  |
| lib/postControls.ts | 460 | مقطع صوتي | — | common | ثابت | الملف غير محوَّل |  |
| lib/postControls.ts | 470 | سنُظهر لك منشورات أقل مثل هذا | — | common | ثابت | الملف غير محوَّل |  |
| lib/postControls.ts | 471 | سنُظهر لك المزيد مثل هذا | — | common | ثابت | الملف غير محوَّل |  |
| lib/postControls.ts | 472 | تم إلغاء التفضيل | — | common | ثابت | الملف غير محوَّل |  |
| lib/postControls.ts | 474 | تعذر حفظ التفضيل، حاول مرة أخرى | — | common | ثابت | الملف غير محوَّل |  |
| lib/postControls.ts | 485 | تم إغلاق التعليقات | — | common | ثابت | الملف غير محوَّل |  |
| lib/postControls.ts | 485 | تم فتح التعليقات | — | common | ثابت | الملف غير محوَّل |  |
| lib/postControls.ts | 487 | تعذر تغيير حالة التعليقات | — | common | ثابت | الملف غير محوَّل |  |
| lib/postControls.ts | 496 | تم تحديث المقطع الصوتي | — | common | ثابت | الملف غير محوَّل |  |
| lib/postControls.ts | 496 | تم حذف المقطع الصوتي | — | common | ثابت | الملف غير محوَّل |  |
| lib/postControls.ts | 498 | تعذر تحديث المقطع الصوتي | — | common | ثابت | الملف غير محوَّل |  |
| lib/profileCompletion.ts | 40 | أدخل اسمك الكامل. | — | common | ثابت | الملف غير محوَّل |  |
| lib/profileCompletion.ts | 41 | الاسم الكامل لا يزيد عن 120 محرفاً. | — | common | ثابت | الملف غير محوَّل |  |
| lib/profileCompletion.ts | 42 | أدخل تاريخ ميلادك. | — | common | ثابت | الملف غير محوَّل |  |
| lib/profileCompletion.ts | 43 | أدخل تاريخ ميلاد صالحاً بصيغة سنة-شهر-يوم. | — | common | ثابت | الملف غير محوَّل |  |
| lib/profileCompletion.ts | 44 | تاريخ الميلاد يجب أن يكون بين 1900 واليوم. | — | common | ثابت | الملف غير محوَّل |  |
| lib/profileCompletion.ts | 45 | اختر الجنس: ذكر أو أنثى. | — | common | ثابت | الملف غير محوَّل |  |
| lib/profileCompletion.ts | 46 | يجب الموافقة على الشروط والأحكام وسياسة الخصوصية للمتابعة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/profileCompletion.ts | 47 | تعذر حفظ بياناتك. أعد المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/profileCompletion.ts | 48 | بنية إكمال التسجيل لم تُطبَّق على قاعدة البيانات بعد. | — | common | ثابت | الملف غير محوَّل |  |
| lib/profileCompletion.ts | 49 | حُفظت بياناتك، لكن تعذر التحقق من اكتمال ملفك. أعد المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/profileCompletion.ts | 238 | [onboarding] فشل حفظ إكمال التسجيل: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/profileFields.ts | 108 | لا جلسة صالحة لقراءة حقول الملف. | — | common | ثابت | الملف غير محوَّل |  |
| lib/profileFields.ts | 115 | [profile] تعذر تحميل حقول الملف المشروطة: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/profileFields.ts | 117 | تعذر قراءة حقول الملف. | — | common | ثابت | الملف غير محوَّل |  |
| lib/profileFields.ts | 122 | لم تُرجِع الدالة صفاً واحداً للملف. | — | common | ثابت | الملف غير محوَّل |  |
| lib/profileFields.ts | 128 | لم تُرجِع الدالة بيانات الملف. | — | common | ثابت | الملف غير محوَّل |  |
| lib/profileFields.ts | 138 | استجابة ناقصة: الحقل ${key} غير موجود. | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/profileFields.ts | 141 | نوع غير صالح للحقل ${key}. | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/profileFields.ts | 146 | استجابة ناقصة: الحقل founder_number غير موجود. | — | common | ثابت | الملف غير محوَّل |  |
| lib/profileFields.ts | 151 | قيمة غير صالحة للحقل founder_number. | — | common | ثابت | الملف غير محوَّل |  |
| lib/profileFields.ts | 156 | [profile] فشل طلب حقول الملف المشروطة: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/profileFields.ts | 157 | فشل طلب حقول الملف. | — | common | ثابت | الملف غير محوَّل |  |
| lib/profileFields.ts | 185 | [profile] تعذر تحميل تفضيلات الحساب: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/profileFields.ts | 203 | [profile] فشل طلب تفضيلات الحساب: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/publishDiagnostics.ts | 29 | بدء النشر | — | common | ثابت | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 30 | التحقق من جلسة الحساب | — | common | ثابت | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 31 | إيقاظ الخادم وفحص الجاهزية | — | common | ثابت | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 32 | ضغط وتجهيز الملف | — | common | ثابت | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 33 | جلب توقيع الرفع من الخادم | — | common | ثابت | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 34 | الرفع الفعلي إلى ImageKit | — | common | ثابت | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 35 | إنشاء سجل media_assets | — | common | ثابت | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 36 | استخراج الصوت وربط سجل الأصوات | — | common | ثابت | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 37 | حفظ المنشور في Supabase (posts.upsert) | — | common | ثابت | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 38 | معالجة الفيديو بعد الحفظ | — | common | ثابت | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 39 | التحقق من الصف المحفوظ | — | common | ثابت | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 83 | الرفع الفعلي إلى ImageKit | — | common | ثابت | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 87 | جلب توقيع الرفع من الخادم | — | common | ثابت | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 91 | ضغط وتجهيز الملف | — | common | ثابت | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 92 | استخراج الصوت وربط سجل الأصوات | — | common | ثابت | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 96 | حفظ المنشور في Supabase (posts.upsert) | — | common | ثابت | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 97 | إنشاء سجل media_assets | — | common | ثابت | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 98 | التحقق من الصف المحفوظ | — | common | ثابت | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 115 | const SIGNATURE_ERROR_PATTERN = /توقيع رفع الوسائط\|imagekit-auth\|تسجيل الدخول قبل رفع الوسائط/i; | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 117 | const IMAGEKIT_UPLOAD_ERROR_PATTERN = /فشل رفع الوسائط\|خدمة رفع الوسائط\|فشل الرفع عبر الخادم\|لم يُرجَع رابط الملف\|رابط الملف بعد الرفع/i; | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 133 | فشل الرفع الفعلي إلى ImageKit (رفض أو انقطاع من ImageKit) | — | common | ثابت | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 134 | فشل جلب توقيع الرفع من الخادم (/api/media/imagekit-auth) — قبل أي إرسال إلى ImageKit | — | common | ثابت | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 135 | فشل ضغط/تجهيز الملف محلياً في المتصفح — قبل أي شبكة | — | common | ثابت | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 136 | فشل كتابة/قراءة المنشور في Supabase (قاعدة البيانات) | — | common | ثابت | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 137 | فشل قبل مرحلة الرفع أو الحفظ (جلسة/شبكة/إيقاظ خادم) | — | common | ثابت | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 169 | const snapshot = [...failures].reverse(); // الأحدث أولاً | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 188 | انتهت مهلة النشر قبل اكتمال الرفع أو الحفظ. | — | common | ثابت | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 188 | خطأ بلا رسالة | — | common | ثابت | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 194 | غير مصنَّف | — | common | ثابت | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 261 | تقرير فشل نشر المنشور — آني | — | common | ثابت | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 262 | توقيع ImageKit مفعّل: ${isImageKitSigningEnabled() ? 'نعم (VITE_IMAGEKIT_SIGNED_URLS=true)' : 'لا'} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 263 | عدد المحاولات الفاشلة المسجلة: ${entries.length} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 266 | الوقت: ${new Date(entry.at).toLocaleString('ar')} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 267 | المرحلة: ${entry.phase} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 268 | التصنيف: ${describePublishKind(entry.kind)} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 273 | رسالة الواجهة: ${entry.userMessage} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 274 | ملاحظة: انتهت مهلة النشر (90 ثانية) ولم يصل رد. | — | common | ثابت | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 276 | لا يوجد فشل نشر مسجل في هذه الجلسة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/publishDiagnostics.ts | 278 | المتصفح: ${navigator.userAgent.slice(0, 160)} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/pushForeground.ts | 47 | آني | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushForeground.ts | 48 | نشاط جديد على حسابك | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNative.ts | 111 | المسار الأصلي غير متاح على هذا الجهاز. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNative.ts | 137 | لم يُصدر نظام الإشعارات رمز جهاز لهذا الجهاز بعد. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNative.ts | 146 | لم يُصدر نظام الإشعارات رمزاً صالحاً لهذا الجهاز. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNative.ts | 153 | تعذر تسجيل الجهاز في نظام الإشعارات. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNotifications.ts | 57 | إشعارات هذا الجهاز مفعّلة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNotifications.ts | 58 | اسمح بالإشعارات من نافذة المتصفح لإكمال التفعيل. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNotifications.ts | 59 | الإشعارات محظورة من إعدادات المتصفح. اسمح بها ثم حاول مجدداً. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNotifications.ts | 61 | على iPhone وiPad لا تصل إشعارات الويب قبل تثبيت التطبيق: افتح آني في Safari، اضغط زر المشاركة، اختر «إضافة إلى الشاشة الرئيسية»، ثم افتح آني | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNotifications.ts | 63 | التطبيق مفتوح من الشاشة الرئيسية — يمكنك الآن تفعيل الإشعارات على هذا الجهاز. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNotifications.ts | 64 | هذا المتصفح لا يدعم إشعارات الويب على هذا الجهاز. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNotifications.ts | 65 | تتطلب الإشعارات فتح التطبيق عبر HTTPS. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNotifications.ts | 66 | تعذر حفظ رمز الإشعارات. تأكد من تطبيق ترحيل قاعدة البيانات ثم حاول مجدداً. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNotifications.ts | 67 | لم يتأكد حفظ رمز الإشعارات على الخادم. أعد المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNotifications.ts | 257 | [push] تعذر ربط إشعارات الصفحة المفتوحة: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/pushNotifications.ts | 331 | [push] تعذر ربط إشعارات الصفحة المفتوحة عند بدء التطبيق: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/pushNotifications.ts | 347 | سجّل الدخول أولاً لتفعيل الإشعارات. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNotifications.ts | 348 | قاعدة البيانات غير مهيأة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNotifications.ts | 351 | تعذر التحقق من الحساب النشط. أعد تسجيل الدخول ثم حاول مجدداً. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNotifications.ts | 352 | الحساب النشط لا يطابق هذا الجهاز. أعد تسجيل الدخول. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNotifications.ts | 386 | خدمة Firebase Messaging غير مدعومة في هذا المتصفح. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNotifications.ts | 398 | لم يُصدر Firebase رمزاً لهذا الجهاز. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNotifications.ts | 409 | [push] تعذر تفعيل إشعارات Firebase: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/pushNotifications.ts | 410 | تعذر تفعيل الإشعارات الآن. تحقق من إعداد Firebase والاتصال ثم حاول مجدداً. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNotifications.ts | 432 | [push] تعذر حفظ رمز الجهاز في device_tokens: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/pushNotifications.ts | 441 | [push] لم يُعِد الخادم صف جهاز مسجّل — لا يُعلن نجاح. | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/pushNotifications.ts | 478 | سجّل الدخول أولاً لتفعيل الإشعارات. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNotifications.ts | 479 | قاعدة البيانات غير مهيأة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNotifications.ts | 481 | تعذر التحقق من الحساب النشط. أعد تسجيل الدخول ثم حاول مجدداً. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNotifications.ts | 482 | الحساب النشط لا يطابق هذا الجهاز. أعد تسجيل الدخول. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNotifications.ts | 484 | المسار الأصلي غير متاح على هذا الجهاز. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNotifications.ts | 498 | تعذر التحقق من الحساب النشط بعد التسجيل. أعد المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNotifications.ts | 499 | تغيّر الحساب النشط أثناء التسجيل. أعد المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNotifications.ts | 513 | سجّل الدخول أولاً لتفعيل إشعارات المكالمات. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNotifications.ts | 514 | قاعدة البيانات غير مهيأة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNotifications.ts | 516 | لم يصل رمز VoIP صالح من النظام. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNotifications.ts | 519 | الحساب النشط لا يطابق هذا الجهاز. أعد تسجيل الدخول. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNotifications.ts | 538 | لا حساب نشط. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNotifications.ts | 539 | قاعدة البيانات غير مهيأة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNotifications.ts | 543 | تعذر التحقق من الحساب النشط قبل إلغاء تسجيل الجهاز. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNotifications.ts | 547 | لا جهاز مسجّل محلياً. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNotifications.ts | 552 | [push] تعذر إلغاء تسجيل الجهاز: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/pushNotifications.ts | 553 | تعذر إلغاء تسجيل هذا الجهاز الآن. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNotifications.ts | 555 | تم إلغاء تسجيل هذا الجهاز. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushNotifications.ts | 557 | [push] تعذر إلغاء تسجيل الجهاز: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/pushNotifications.ts | 558 | تعذر إلغاء تسجيل هذا الجهاز الآن. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushSignOut.ts | 26 | تعذر إلغاء تسجيل هذا الجهاز من الإشعارات، فلم تُنهَ الجلسة. تحقق من الاتصال وأعد المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushSignOut.ts | 29 | أُلغي تسجيل هذا الجهاز، لكن تعذر إنهاء الجلسة. أعد المحاولة أو أعد تحميل الصفحة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushSignOut.ts | 32 | تعذر التحقق من الجلسة الحالية، فلم يُنهَ تسجيل هذا الجهاز ولم تُنهَ الجلسة. تحقق من الاتصال وأعد المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushSignOut.ts | 35 | تم إلغاء تسجيل هذا الجهاز من الإشعارات وتسجيل الخروج. | — | common | ثابت | الملف غير محوَّل |  |
| lib/pushSignOut.ts | 38 | تم تسجيل الخروج. لم يكن هذا الجهاز مسجلاً للإشعارات. | — | common | ثابت | الملف غير محوَّل |  |
| lib/reportSubmit.ts | 111 | سبق أن أبلغت عن هذا المنشور. | — | common | ثابت | الملف غير محوَّل |  |
| lib/reportSubmit.ts | 113 | لم يتم تجهيز جدول البلاغات بعد في قاعدة البيانات. طبّق ملف الترحيل supabase/migrations لتفعيل الإبلاغ. | — | common | ثابت | الملف غير محوَّل |  |
| lib/reportSubmit.ts | 115 | تعذر تسجيل البلاغ: صلاحيات الجدول تمنع الإرسال. راجع سياسات RLS في supabase/migrations. | — | common | ثابت | الملف غير محوَّل |  |
| lib/reportSubmit.ts | 117 | تعذر إرسال البلاغ، حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| lib/roseBadge.ts | 215 | [profile] تعذّر تحميل حالة وسام الوردة: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/roseBadge.ts | 222 | [profile] فشل طلب وسام الوردة: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/roseBadge.ts | 244 | عميل Supabase غير متاح؛ لم يُحفظ موضع الوردة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/roseBadge.ts | 247 | لا جلسة؛ لم يُحفظ موضع الوردة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/roseBadge.ts | 252 | موضع أو حجم غير صالح؛ لم يُحفظ شيء. | — | common | ثابت | الملف غير محوَّل |  |
| lib/roseBadge.ts | 270 | أعمدة وسام الوردة غير موجودة على القاعدة بعد؛ لم يُحفظ شيء. | — | common | ثابت | الملف غير محوَّل |  |
| lib/roseBadge.ts | 272 | تعذّر حفظ موضع الوردة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/roseBadge.ts | 277 | لم يؤكد الخادم حفظ موضع الوردة؛ أُعيدت القيم السابقة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/roseBadge.ts | 283 | فشل طلب حفظ موضع الوردة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/sandbox.ts | 112 | popularity_points: number; // دائمًا 0 في Sandbox | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/sandbox.ts | 145 | اتصال قاعدة البيانات غير متاح | — | common | ثابت | الملف غير محوَّل |  |
| lib/sandbox.ts | 210 | اتصال قاعدة البيانات غير متاح | — | common | ثابت | الملف غير محوَّل |  |
| lib/sandbox.ts | 227 | اتصال قاعدة البيانات غير متاح أو معرف المستخدم ناقص | — | common | ثابت | الملف غير محوَّل |  |
| lib/sandbox.ts | 235 | المخطط للمستخدمين المصادقين (تُمنح في الترحيل SQL عبر | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/sandbox.ts | 241 | اتصال قاعدة البيانات غير متاح | — | common | ثابت | الملف غير محوَّل |  |
| lib/sandbox.ts | 254 | اتصال قاعدة البيانات غير متاح | — | common | ثابت | الملف غير محوَّل |  |
| lib/sandbox.ts | 267 | اتصال قاعدة البيانات غير متاح | — | common | ثابت | الملف غير محوَّل |  |
| lib/sandbox.ts | 291 | اتصال قاعدة البيانات غير متاح. | — | common | ثابت | الملف غير محوَّل |  |
| lib/sandbox.ts | 329 | اتصال قاعدة البيانات غير متاح أو معرف المستخدم ناقص | — | common | ثابت | الملف غير محوَّل |  |
| lib/sandbox.ts | 357 | اتصال قاعدة البيانات غير متاح | — | common | ثابت | الملف غير محوَّل |  |
| lib/sandbox.ts | 382 | اتصال قاعدة البيانات غير متاح | — | common | ثابت | الملف غير محوَّل |  |
| lib/sandbox.ts | 407 | اتصال قاعدة البيانات غير متاح. | — | common | ثابت | الملف غير محوَّل |  |
| lib/sandbox.ts | 444 | اتصال قاعدة البيانات غير متاح. | — | common | ثابت | الملف غير محوَّل |  |
| lib/sandbox.ts | 473 | اتصال قاعدة البيانات غير متاح | — | common | ثابت | الملف غير محوَّل |  |
| lib/sandbox.ts | 492 | اتصال قاعدة البيانات غير متاح. | — | common | ثابت | الملف غير محوَّل |  |
| lib/sandbox.ts | 517 | اتصال قاعدة البيانات غير متاح. | — | common | ثابت | الملف غير محوَّل |  |
| lib/sandbox.ts | 534 | اتصال قاعدة البيانات غير متاح. | — | common | ثابت | الملف غير محوَّل |  |
| lib/sandbox.ts | 563 | اتصال قاعدة البيانات غير متاح | — | common | ثابت | الملف غير محوَّل |  |
| lib/sandbox.ts | 584 | اتصال قاعدة البيانات غير متاح. | — | common | ثابت | الملف غير محوَّل |  |
| lib/sandbox.ts | 613 | اتصال قاعدة البيانات غير متاح. | — | common | ثابت | الملف غير محوَّل |  |
| lib/sandbox.ts | 639 | اتصال قاعدة البيانات غير متاح. | — | common | ثابت | الملف غير محوَّل |  |
| lib/sandbox.ts | 669 | اتصال قاعدة البيانات غير متاح | — | common | ثابت | الملف غير محوَّل |  |
| lib/sandbox.ts | 695 | اتصال قاعدة البيانات غير متاح | — | common | ثابت | الملف غير محوَّل |  |
| lib/sounds.ts | 81 | الصوت الأصلي - ${(creatorName \|\| '').trim() \|\| 'المستخدم'} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/storyFilters.ts | 33 | أصلي | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 36 | أبيض وأسود | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 37 | رمادي | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 38 | أحادي داكن | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 39 | فضي | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 40 | سيبيا | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 43 | زاهي | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 44 | هادئ | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 45 | باهت | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 48 | دافئ | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 55 | بارد | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 62 | فينتج | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 67 | باستيل | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 68 | استوائي | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 69 | نعناعي | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 72 | سطوع عالٍ | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 73 | إضاءة ناعمة | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 74 | تعتيم سينمائي | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 75 | توازن الإضاءة | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 76 | غروب | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 77 | إضاءة الظلال | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 80 | سينمائي | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 81 | تل أورنج | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 82 | بلوكباستر | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 83 | نوار | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 84 | فيلم قديم | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 85 | نيون | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 88 | بورتريه | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 89 | نعومة الألوان | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 90 | تباين محسّن | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 91 | طبيعي | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 92 | توهج | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 95 | عتيق | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 96 | درجات البني | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 97 | أفلام باهتة | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 98 | حراري | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 99 | أخضر ساطع | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 100 | دوتون | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 103 | حالم | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 104 | بولارويد | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 105 | ساعة ذهبية | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 106 | أرجواني نيلي | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 107 | ليل بارد | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFilters.ts | 108 | كاندي | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 23 | القاهرة | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 24 | تجوال | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 25 | المراعي | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 26 | أميري | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 27 | رقعة | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 28 | رقعة حبر | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 29 | ريم كوفي | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 30 | كوفي | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 31 | نسخ | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 32 | نسخ حديث | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 33 | شهرزاد | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 34 | لطيف | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 35 | المسيري | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 36 | تشانغا | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 37 | مدى | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 38 | مركزي | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 39 | هرمتان | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 40 | بالو | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 41 | IBM بلكس | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 42 | الإسكندرية | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 43 | كوفام | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 44 | مرحي (حركي) | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 45 | ريدكس | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 46 | روبيك | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 47 | رقاص (عريض) | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 48 | لاله زار | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 49 | كاتبة | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 50 | جمهورية | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 51 | قاهري | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 52 | كلزار (نستعليق) | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 53 | فايبس | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 56 | آيفون (SF) | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 60 | آيفون عربي | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 127 | بدون خلفية | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 128 | أسود | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 129 | أبيض | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 130 | أحمر | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 131 | أزرق | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 132 | أخضر | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 133 | أصفر | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 134 | بنفسجي | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 135 | وردي | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 136 | تدرّج | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 140 | عادي | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 141 | آلة كاتبة | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 142 | انبثاق | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 143 | من الأسفل | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 144 | من الأعلى | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 145 | من اليمين | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 146 | من اليسار | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 147 | قفز | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 148 | توهج | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 159 | محاذاة لليمين | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 160 | محاذاة للمنتصف | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyFonts.ts | 161 | محاذاة لليسار | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyReplyMessages.ts | 30 | return /تمت الإشارة إليك/.test(text); | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/storyReplyMessages.ts | 514 | [story reply] نجح الإدراج بعد محاولة توافق. | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/storyReplyMessages.ts | 553 | [story reply] تعذر إدراج الرد في messages؛ فحص إمكانية تراجع توافقي. | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/storyReplyMessages.ts | 566 | [story reply] استمر خطأ مخطط PostgREST بعد إعادة المحاولة؛ إيقاف بلا إسقاط أعمدة. | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/storyReplyMessages.ts | 583 | [story reply] إسقاط أعمدة اختيارية من محاولة الإدراج. | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/storyUpload.ts | 63 | أُلغيت العملية. | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyUpload.ts | 69 | أُلغيت العملية. | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyUpload.ts | 81 | يجب تسجيل الدخول قبل رفع الوسائط. | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyUpload.ts | 117 | مسارات /api لا تصل إلى خدمة الـAPI على هذا المضيف:  | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyUpload.ts | 118 | /api/media/imagekit-auth أعاد صفحة بدل JSON.  | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyUpload.ts | 119 | أضف API_PROXY_TARGET في إعدادات بناء النشر (Netlify) بعنوان خدمة الـAPI،  | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyUpload.ts | 120 | أو افتح التطبيق من مضيف الـAPI نفسه. | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyUpload.ts | 126 | تعذر تجهيز توقيع رفع الوسائط (HTTP ${response.status}) — الخادم ما يزال يُقلَع أو غير متاح${serverError ?  | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/storyUpload.ts | 128 | تعذر تجهيز توقيع رفع الوسائط. | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyUpload.ts | 176 | أُلغيت العملية. | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyUpload.ts | 192 | حجم ملف GIF/SVG يتجاوز الحد الأقصى المسموح (2 ميغابايت). اختر ملفاً أصغر. | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyUpload.ts | 203 | ملف SVG يحتوي على محتوى غير آمن (برمجيات نشطة) ولا يمكن رفعه. | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyUpload.ts | 283 | مفتاح ImageKit العام مفقود من إعدادات الخادم (IMAGEKIT_PUBLIC_KEY). | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyUpload.ts | 315 | نجح الرفع لكن لم يُرجَع رابط الملف. | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyUpload.ts | 318 | تعذر قراءة رابط الملف بعد الرفع. | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyUpload.ts | 336 | فشل رفع الوسائط (HTTP ${xhr.status})${detail ?  | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/storyUpload.ts | 341 | تعذر الاتصال بخدمة رفع الوسائط. | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyUpload.ts | 345 | أُلغيت عملية رفع الوسائط. | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyUpload.ts | 356 | يجب تسجيل الدخول قبل رفع الوسائط. | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyUpload.ts | 385 | فشل الرفع عبر الخادم (${detail}) | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/storyUpload.ts | 394 | [upload] رفض ImageKit التوقيع — تحويل الرفع عبر الخادم (بلا توقيع) | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/storyUpload.ts | 422 | فشل رفع الوسائط | — | common | ثابت | الملف غير محوَّل |  |
| lib/storyUpload.ts | 424 | تعذر رفع ملف الوسائط. حاول مرة أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| lib/supabase.ts | 86 | [supabase] تعذر إنشاء عميل Supabase بالإعدادات الحالية — إعادة المحاولة بقيم الاحتياط العام. | — | common | ثابت | الملف غير محوَّل |  |
| lib/supabase.ts | 136 | [supabase] تعذر تفعيل سجل روابط ImageKit — التخزين الأصلي يعمل كما هو | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/textLayout.ts | 111 | ${text} — الاسم كاملاً؛ اسحب أفقياً لعرضه كله | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/textScale.ts | 49 | /\.twemoji-image\b/, // صور الإيموجي: أبعادها بالبكسل في TwemojiText | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/textScale.ts | 50 | /\.comment-avatar-fallback\b/, // حرف داخل دائرة avatar ثابتة 36px | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/textScale.ts | 51 | /\.unified-story-avatar-fallback\b/, // حرف داخل دائرة avatar القصة الثابتة | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/textScale.ts | 52 | /\.aani-call-avatar(?:-[a-z-]+)?\b/, // أحرف avatar مكالمة بأحجام 44/36/22px | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/textScale.ts | 53 | /\.aani-susp__avatar-fallback\b/, // حرف avatar شاشة الإيقاف | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/types.ts | 97 | إشارات | — | common | ثابت | الملف غير محوَّل |  |
| lib/types.ts | 289 | عضو جديد | — | common | ثابت | الملف غير محوَّل |  |
| lib/types.ts | 290 | عضو آني | — | common | ثابت | الملف غير محوَّل |  |
| lib/types.ts | 291 | مستخدم | — | common | ثابت | الملف غير محوَّل |  |
| lib/types.ts | 292 | مستخدم جديد | — | common | ثابت | الملف غير محوَّل |  |
| lib/types.ts | 293 | مستخدم آني | — | common | ثابت | الملف غير محوَّل |  |
| lib/types.ts | 329 | ${thousands >= 10 ? Math.round(thousands) : thousands.toFixed(1).replace(/\.0$/, "")} ألف | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/types.ts | 332 | ${millions >= 10 ? Math.round(millions) : millions.toFixed(1).replace(/\.0$/, "")} مليون | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/uploadLedgerQueue.ts | 29 | const MAX_RETRY_DELAY_MS = 6 * 60 * 60 * 1000; // سقف الـ Backoff: 6 ساعات | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/uploadLedgerQueue.ts | 32 | const MAX_FLUSH_CYCLES = 10; // 10 دفعات × 20 = 200 إدخال كحد أقصى لكل استدعاء | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/uploadLedgerQueue.ts | 33 | const MAX_SINGLE_TIMER_MS = 60 * 60 * 1000; // أطول مؤقت استحقاق (يُعاد جدولته لاحقاً) | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/uploadLedgerQueue.ts | 58 | دورة دفع واحدة: تعالج حتى FLUSH_BATCH إدخالاً مستحقاً. النجاح الوحيد | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/uploadLedgerQueue.ts | 59 | (حذف الإدخال من الطابور) هو تأكيد الخادم عبر post() → true. الفشل يعيد | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/uploadLedgerQueue.ts | 60 | الإدخال بBackoff أطول — بلا إسقاط أبداً. remainingDue يخبر المتصل إن كان | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/uploadLedgerQueue.ts | 61 | لا بد من دورة تالية فورية (الطابور أكبر من الدفعة) — دالة صرفة. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/uploadLedgerQueue.ts | 95 | سلسلة تخزين مرنة: يُجرَّب كل مُنشئ بالترتيب عند أول استخدام؛ وفشل أي عملية | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/uploadLedgerQueue.ts | 96 | على المخزن الحالي (فشل فتح IndexedDB، فشل كتابة، حصة ممتلئة...) يتراجع | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/uploadLedgerQueue.ts | 97 | تلقائياً للمخزن التالي ويُعلن بتحذير — مع ترحيل ما يمكن قراءته من المخزن | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/uploadLedgerQueue.ts | 98 | الفاشل قبل التخلي عنه، فلا يُفقد إدخال بسبب الانتقال نفسه. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/uploadLedgerQueue.ts | 121 | [upload-ledger] فشلت عملية ${operation} في ${active.name} — الانتقال إلى التخزين البديل: | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/uploadLedgerQueue.ts | 241 | store.put(entry)); // upsert — idempotent بالرابط | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/uploadLedgerQueue.ts | 269 | [upload-ledger] فشلت كتابة التخزين المحلي: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/uploadLedgerQueue.ts | 321 | إعادة إرسال الإدخالات المستحقة — دفعة تلو دفعة حتى إفراغ الطابور المستحق | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/uploadLedgerQueue.ts | 322 | أو بلوغ سقف الدورات، ثم جدولة فورية لأي فائض بدل انتظار حدث خارجي. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/uploadLedgerQueue.ts | 323 | النجاح الوحيد هو حذف الإدخال بعد تأكيد الخادم. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/uploadLedgerQueue.ts | 330 | if (!token) return; // الجلسة غير متاحة — المحفزات القادمة ستحاول من جديد | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/uploadLedgerQueue.ts | 365 | جدولة محاولة قادمة عند موعد استحقاق أقدم إدخال (مؤقت واحد بلا تكدس). | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/uploadLedgerQueue.ts | 366 | hasUnprocessedDue: صحيح فقط حين تبقى إدخالات مستحقة لم تُعالج (فائض دفعات) — | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/uploadLedgerQueue.ts | 367 | عندها المحاولة الفورية مسموحة؛ غير ذلك لا مؤقتات فارغة بلا عمل. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/uploadLedgerQueue.ts | 437 | return response.ok; // التأكيد الخادمي فقط — 2xx وحده يعني أن السجل حُفظ فعلاً | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| lib/userSuggestions.ts | 41 | إعدادات Supabase غير مكتملة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/userSuggestions.ts | 56 | تعذر تحميل الاقتراحات. | — | common | ثابت | الملف غير محوَّل |  |
| lib/userSuggestionsCore.ts | 33 | لديكم أصدقاء مشتركون | — | common | ثابت | الملف غير محوَّل |  |
| lib/userSuggestionsCore.ts | 34 | يتابعه شخص من دائرتك | — | common | ثابت | الملف غير محوَّل |  |
| lib/userSuggestionsCore.ts | 35 | حساب مقترح لك | — | common | ثابت | الملف غير محوَّل |  |
| lib/usernameAvailability.ts | 94 | [username] تعذر التحقق من توفر الاسم: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/usernameAvailability.ts | 108 | [username] فشل طلب توفر الاسم: | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| lib/usernameRules.ts | 38 | من محرف واحد إلى 32 محرفاً: حروف إنجليزية (a-z) أو أرقام (0-9) أو نقطة أو شرطة سفلية، بلا مسافات. | — | common | ثابت | الملف غير محوَّل |  |
| lib/usernameRules.ts | 41 | اسم المستخدم هذا مستخدم بالفعل | — | common | ثابت | الملف غير محوَّل |  |
| lib/usernameRules.ts | 44 | أدخل اسم مستخدم. | — | common | ثابت | الملف غير محوَّل |  |
| lib/usernameRules.ts | 45 | اسم المستخدم لا يزيد عن ${USERNAME_MAX_LENGTH} محرفاً. | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| lib/usernameRules.ts | 47 | اسم المستخدم يقبل الحروف الإنجليزية والأرقام والنقطة والشرطة السفلية فقط، بلا مسافات أو محارف أخرى. | — | common | ثابت | الملف غير محوَّل |  |
| lib/usernameRules.ts | 48 | اسم المستخدم مستخدم بالفعل. اختر اسماً آخر. | — | common | ثابت | الملف غير محوَّل |  |
| lib/usernameRules.ts | 53 | اسم المستخدم متاح. | — | common | ثابت | الملف غير محوَّل |  |
| lib/usernameRules.ts | 54 | هذا اسم المستخدم الحالي لحسابك. | — | common | ثابت | الملف غير محوَّل |  |
| lib/usernameRules.ts | 55 | تعذر التحقق من توفر اسم المستخدم الآن. أعد المحاولة. | — | common | ثابت | الملف غير محوَّل |  |
| lib/videoPoster.ts | 8 | انتهت مهلة تجهيز إطار الفيديو. | — | common | ثابت | الملف غير محوَّل |  |
| lib/videoPoster.ts | 16 | تعذر قراءة الفيديو لإنشاء صورة الغلاف. | — | common | ثابت | الملف غير محوَّل |  |
| lib/videoPoster.ts | 52 | تعذر تحديد أبعاد الفيديو. | — | common | ثابت | الملف غير محوَّل |  |
| lib/videoPoster.ts | 76 | تعذر تجهيز صورة الغلاف. | — | common | ثابت | الملف غير محوَّل |  |
| lib/videoPoster.ts | 95 | تعذر ضغط صورة الغلاف إلى أقل من 100KB. | — | common | ثابت | الملف غير محوَّل |  |
| lib/walletBalanceStore.ts | 81 | مجاني ${amount(wallet.free_balance)} · قديم ${amount(wallet.legacy_balance)} · مدفوع ${amount(wallet.paid_balance)} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| modules/admin-broadcast/AdminBroadcastBubble.tsx | 24 | إغلاق الإشعار | — | common | ثابت | الملف غير محوَّل |  |
| modules/admin-broadcast/AdminBroadcastSection.tsx | 64 | تعذر إرسال الإشعار. | — | common | ثابت | الملف غير محوَّل |  |
| modules/admin-broadcast/AdminBroadcastSection.tsx | 68 | تعذر تأكيد نجاح الإرسال من الخادم. | — | common | ثابت | الملف غير محوَّل |  |
| modules/admin-broadcast/AdminBroadcastSection.tsx | 76 | تم إرسال الإشعار إلى ${outcome.value.data.recipients} حساب. | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| modules/admin-broadcast/AdminBroadcastSection.tsx | 81 | تعذر إرسال الإشعار. | — | common | ثابت | الملف غير محوَّل |  |
| modules/admin-broadcast/AdminBroadcastSection.tsx | 91 | يظهر النص كفقاعة بيضاء أسفل شريط القصص في الرئيسية، ويُسجَّل في إشعارات كل حساب، | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| modules/admin-broadcast/AdminBroadcastSection.tsx | 92 | ويُرسل إلى أجهزة المستخدمين المسجلة عبر قائمة الإرسال الحالية. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| modules/admin-broadcast/AdminBroadcastSection.tsx | 101 | اكتب رسالة الإشعار لجميع المستخدمين… | — | common | ثابت | الملف غير محوَّل |  |
| modules/admin-broadcast/AdminBroadcastSection.tsx | 102 | نص الإشعار | — | common | ثابت | الملف غير محوَّل |  |
| modules/admin-broadcast/AdminBroadcastSection.tsx | 112 | {new Intl.NumberFormat('ar').format(count)} / {new Intl.NumberFormat('ar').format(ADMIN_BROADCAST_MAX_LENGTH)} حرف | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| modules/admin-broadcast/AdminBroadcastSection.tsx | 114 | {new Intl.NumberFormat('ar').format(byteCount)} / {new Intl.NumberFormat('ar').format(ADMIN_BROADCAST_MAX_BYTES)} بايت | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| modules/admin-broadcast/AdminBroadcastSection.tsx | 124 | معاينة | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| modules/admin-broadcast/AdminBroadcastSection.tsx | 132 | جارٍ الإرسال… | — | common | ثابت | الملف غير محوَّل |  |
| modules/admin-broadcast/AdminBroadcastSection.tsx | 132 | إرسال للجميع | — | common | ثابت | الملف غير محوَّل |  |
| modules/admin-broadcast/AdminBroadcastSection.tsx | 140 | إلغاء | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| modules/admin-broadcast/AdminBroadcastSection.tsx | 148 | معاينة الإشعار | — | common | ثابت | الملف غير محوَّل |  |
| modules/admin-broadcast/adminBroadcast.ts | 9 | اني \| Ani | — | common | ثابت | الملف غير محوَّل |  |
| modules/admin-broadcast/adminBroadcast.ts | 14 | النص يتجاوز الحد الآمن (${ADMIN_BROADCAST_MAX_LENGTH} حرف و${ADMIN_BROADCAST_MAX_BYTES} بايت). | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| modules/admin-broadcast/adminBroadcast.ts | 56 | اكتب نص الإشعار أولاً. | — | common | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 116 | ${diagnosticId}${clicked ? ' — سُجّل الضغط' : ''} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 143 | نُسخ التقرير بلا أسرار. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 145 | تعذر النسخ: ${safeErrorMessage(failure)} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 162 | أداة تشخيص مستقلة: تقرأ وتقيس، ولا تغيّر أي إعداد إنتاجي ولا ترسل إشعارات من تلقاء نفسها. | — | notifications | ثابت (JSX) | الملف غير محوَّل |  |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 170 | جارٍ الفحص… | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 170 | بدء الفحص الشامل | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 173 | إعادة الفحص | — | notifications | ثابت (JSX) | الملف غير محوَّل |  |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 176 | جارٍ الاختبار… | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 176 | اختبار إشعار | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 179 | جارٍ اختبار Push… | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 179 | اختبار Push والجهاز في الخلفية | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 200 | ابدأ بالفحص الشامل. لن يُعلن أي نجاح بلا دليل، ولن يُدَّعى وصول Push أثناء إغلاق التطبيق | — | notifications | ثابت (JSX) | الملف غير محوَّل |  |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 201 | بلا حدث يسجّله عامل الخدمة. | — | notifications | ثابت (JSX) | الملف غير محوَّل |  |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 216 | نعم | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 216 | لا | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 220 | محلي | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 220 | غير محفوظ | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 232 | مسح السجل المحلي | — | notifications | ثابت (JSX) | الملف غير محوَّل |  |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 321 | المسار: {DIAGNOSTICS_ROUTE_PATH} · الحالات: {Object.values(STATUS_LABELS).join(' · ')} | — | notifications | ثابت (JSX) | الملف غير محوَّل |  |
| modules/notification-diagnostics/NotificationDiagnosticsPage.tsx | 58 | فحص نظام الإشعارات متاح للمسؤول المعتمد فقط. الصلاحية تُتحقق في الخادم، ولا تُستنتج من الواجهة. | — | notifications | ثابت (JSX) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.adapters.ts | 118 | لم يُجرَّب: الإذن أو عامل الخدمة غير جاهز. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.adapters.ts | 134 | لا جلسة نشطة: تعذر فحص الأجهزة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.adapters.ts | 137 | لا جلسة نشطة: تعذر فحص المهام. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.adapters.ts | 137 | لا جلسة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.adapters.ts | 193 | دالة الاختبار الخادمية غير منشورة: لا يمكن إنشاء إشعار اختباري حقيقي من الواجهة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.adapters.ts | 194 | رفض الخادم طلب الاختبار: ${safeErrorMessage(error)} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.adapters.ts | 216 | أرسلت الدالة الاختيارية إشعاراً مباشراً إلى الجهاز المصرح به. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.adapters.ts | 217 | أنشأ الخادم مهمة إشعار اختبارية، والعامل لا يمرّر معرّف التشخيص. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.adapters.ts | 218 | لم تُؤكد الدالة إرسال الإشعار. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.adapters.ts | 230 | دالة الاختبار الخادمية غير منشورة: لا يمكن إنشاء مهمة إشعار حقيقية من الواجهة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.adapters.ts | 231 | تعذر طلب الاختبار: ${safeErrorMessage(error)} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 28 | لا جلسة نشطة | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 29 | الفحص جرى قبل تسجيل الدخول، فمعظم مراحل الأجهزة والمهام غير قابلة للقياس. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 34 | مرحلة الاتصال بالجلسة: FAILED | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 35 | سجّل الدخول بحساب مسؤول معتمد ثم أعد الفحص. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 44 | إذن الإشعارات مرفوض | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 45 | المتصفح يرفض عرض الإشعارات لهذا الموقع، فلا يمكن أن يظهر أي إشعار. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 51 | من إعدادات المتصفح: اسمح بالإشعارات لهذا الموقع ثم أعد الفحص. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 57 | الإذن لم يُطلب بعد | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 58 | لا يوجد إشعار مسموح قبل منح الإذن؛ التسجيل قد ينجح بلا صلاحية عرض. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 64 | فعّل الإشعارات من واجهة التطبيق (على iOS بعد التثبيت فقط). | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 72 | المتصفح لا يدعم إشعارات الويب | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 73 | لا Notification أو لا Service Worker: لا مسار لاستقبال Push أو عرضه. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 79 | Notification: ${snapshot.capabilities.notificationApi ? 'مدعوم' : 'غير مدعوم'} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 80 | Service Worker: ${snapshot.capabilities.serviceWorker ? 'مدعوم' : 'غير مدعوم'} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 82 | استخدم متصفحاً حديثاً (Chrome/Edge/Safari 16.4+)، أو ثبّت التطبيق على iPhone. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 90 | التطبيق غير مثبت على iPhone/iPad | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 91 | Web Push على iOS لا يعمل قبل «إضافة إلى الشاشة الرئيسية» والفتح من الأيقونة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 97 | Safari ← مشاركة ← إضافة إلى الشاشة الرئيسية، ثم افتح آني من الأيقونة وأعد الفحص. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 105 | عامل الخدمة غير مسجّل | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 106 | بلا عامل خدمة مسجّل على /firebase-messaging-sw.js لا يوجد من يستقبل Push في الخلفية. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 111 | التسجيلات = ${snapshot.serviceWorker.registrations.length} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 112 | أعد تفعيل الإشعارات من واجهة التطبيق؛ إن استمر الفشل فافحص مسار التسجيل ونطاقه. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 120 | عامل الخدمة المنشور لا يحمل جسر التشخيص | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 121 | التسجيل قائم لكن العامل لم يردّ على رسالة التشخيص، فالنسخة المنشورة أقدم من المستودع. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 127 | أعد نشر الواجهة (أو حدّث عامل الخدمة) ثم أعد الفحص. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 136 | ملف عامل الخدمة المنشور لا يطابق المتوقع | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 137 | ملف العامل المنشور لا يحمل الأيقونة أو منع التكرار المتوقع، فقد تظهر الإشعارات بمربع فارغ أو مكررة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 143 | تأكد أن النشر الأخير يحمل نسخة المستودع من public/firebase-messaging-sw.js. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 151 | إعدادات Firebase غير مضمّنة في البناء | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 152 | قيم إعداد تطبيق الويب ناقصة في الحزمة المنشورة، فلا يمكن تهيئة Messaging ولا إصدار رمز. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 158 | ناقص: ${snapshot.firebase.missingKeys.join(', ')} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 159 | مشروع Firebase مرفوض (المشروع القديم) | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 160 | اضبط VITE_FIREBASE_* في بيئة البناء (Netlify/Render) ثم أعد النشر. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 168 | مفتاح VAPID غير مضبوط | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 169 | بدون مفتاح VAPID لا يصدر Firebase رمزاً، ولا يوجد اشتراك Push لهذا الجهاز. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 174 | VITE_FIREBASE_VAPID_KEY فارغ | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 175 | أضف مفتاح VAPID العام من Firebase Console إلى متغيرات البناء ثم أعد النشر. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 183 | تعذر إصدار رمز FCM | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 184 | طلب الرمز فشل، فلا يوجد عنوان لهذا الجهاز في Firebase. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 189 | بلا رسالة من Firebase | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 190 | راجع إعدادات Firebase وVAPID، وتأكد أن إشعارات Service Worker مسموحة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 199 | لا أجهزة نشطة للمستلم | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 199 | هذا التثبيت غير مسجّل | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 201 | لا صف نشط في device_tokens للحساب: العامل لن يجد جهازاً يرسل إليه، وقد تبقى المهمة بلا تسليم. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 202 | أجهزة الحساب مسجّلة، لكن معرّف هذا التثبيت غير موجود: إشعار هذا الجهاز لن يصل. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 208 | الأجهزة النشطة = ${snapshot.devices.activeCount} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 209 | معرّف التثبيت = ${snapshot.installationIdPrefix \|\| 'غير محفوظ محلياً'} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 211 | افتح واجهة الإشعارات في التطبيق واضغط التفعيل ليُسجَّل الجهاز (aani_register_device_token). | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 219 | تسجيل مكرر للتثبيت نفسه | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 220 | أكثر من صف نشط للمعرّف نفسه: قد يصل الإشعار مرتين على الجهاز نفسه. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 225 | عدد التكرار = ${snapshot.devices.duplicateInstallations} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 226 | راجع صفوف device_tokens لهذا الحساب وألغِ الزائد عبر aani_revoke_device_token. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 234 | مهام الإرسال غير مقروءة من الواجهة | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 235 | notification_outbox بلا أي سياسة RLS للمستخدم؛ قراءتها تحتاج دالة الأداة الخادمية غير المنشورة بعد. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 240 | الدالة غير موجودة | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 241 | طبّق ملف SQL الأداة (بعد المراجعة) لتصبح المهام والأجهزة والجدولة مقروءة للمسؤول. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 249 | مهام إشعار فاشلة في الـOutbox | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 250 | العامل سجّل فشلاً نهائياً لمهمة: السبب مكتوب في last_error للصف. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 257 | ${task.eventType}: ${task.lastError \|\| 'بلا رسالة'} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 258 | اقرأ last_error للمهمة الفاشلة: قد يكون رمزاً غير صالح أو رفضاً من Firebase أو خطأ شبكة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 266 | مهام لم تُعالج بعد | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 267 | توجد مهام pending: العامل إما لا يعمل، أو لم يحن وقتها، أو توقفت الجدولة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 273 | تحقق من cron التشغيل ومن نشر push-outbox ثم شغّل العامل يدوياً مرة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 281 | الجدولة لا تعمل | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 282 | الجدولة معرّفة لكن لا تشغيل مسجّل لها، فالمهام تنتظر إلى ما لا نهاية. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 287 | لا تشغيل مسجّل | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 288 | أعد جدولة عامل الإرسال (pg_cron) أو استخدم مُشغّلاً خارجياً. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 296 | عامل الإرسال غير مثبت | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 297 | لا مهمة أنهِيت بنجاح مسجّلة، فلا دليل على أن العامل يعمل أو أن الجدولة تستدعيه. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 302 | المهام المقروءة = ${snapshot.outbox.recent.length} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 303 | أنشئ إشعاراً حقيقياً أو استخدم اختبار Push، ثم راجع status المهمة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 311 | Firebase رفض الطلب | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 312 | استجابة Firebase فاشلة للمهمة: الإرسال توقف قبل أي احتمال وصول. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 318 | اقرأ رمز خطأ Firebase في المهمة: رمز غير صالح، مشروع خاطئ، أو حساب خدمة ناقص. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 326 | Firebase قبل الطلب، ثم لا دليل على وصول Push | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 327 | قبول Firebase يعني قبول الطلب فقط: لا يثبت وصول الحدث إلى عامل الخدمة ولا عرض الإشعار. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 333 | استجابة Firebase = success | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 334 | استقبال Push = ${statusOf(stages, 'push-received') ?? 'NOT_TESTED'} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 336 | افحص وصول الحدث: عامل خدمة قديم، اشتراك Push منتهٍ، أو رمز أُلغي. لا تعتبر INFO من Firebase نجاحاً. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 344 | وصل Push لكن العرض فشل | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 345 | الحدث وصل إلى عامل الخدمة، وفشل تنفيذ showNotification: لا إشعار مرئي. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 351 | افحص إذن الإشعارات داخل العامل وبيانات showNotification (أيقونة/وسم). | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 359 | فتح التطبيق بعد الضغط لم يُختبر | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 360 | العرض نجح، لكن فتح المسار بعد الضغط يحتاج ضغطاً فعلياً على الإشعار. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 365 | لم يُسجَّل حدث notification_clicked | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 366 | اضغط الإشعار نفسه ثم أعد الفحص: يُسجَّل notification_clicked وفتح المسار. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 374 | بانتظار دليل من الجهاز | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 375 | لا قناة لتأكيد لحظة وصول Push، ولن يُدَّعى الوصول بلا حدث مسجّل من عامل الخدمة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 380 | لم يُسجَّل حدث push_received خلال المهلة | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 381 | أعد الفحص بعد وصول إشعار حقيقي، أو استخدم اختبار Push مع دالة الاختبار المنشورة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 389 | مسار الاختبار الحقيقي غير منشور | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 390 | لا دالة اختبار خادمية منشورة، فلا يمكن إنشاء مهمة إشعار اختبارية مقيّدة من الواجهة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 395 | دالة الاختبار غير منشورة | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.causes.ts | 396 | أضف دالة الاختبار الخادمية (موجودة في مصدر الأداة) بعد مراجعة صلاحياتها، ثم حدّث الصفحة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 33 | الجلسة نشطة والاتصال بقاعدة البيانات متاح. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 34 | الحساب | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 36 | لا جلسة نشطة: أكثر مراحل الفحص تحتاج حساباً مسجّلاً. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 39 | إذن الإشعارات ممنوح لهذا المتصفح. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 41 | إذن الإشعارات مرفوض: لا يمكن عرض أي إشعار حتى يُسمح به. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 43 | لم يُطلب الإذن بعد، فلا يوجد إشعار مسموح. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 45 | هذا المتصفح لا يوفّر واجهة الإشعارات. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 49 | المتصفح لا يدعم واجهة أو عاملاً لازماً لإشعارات الويب. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 50 | مدعوم | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 50 | غير مدعوم | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 51 | مدعوم | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 51 | غير مدعوم | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 54 | لا توجد واجهة PushManager: مسار الاشتراك المباشر غير متاح. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 55 | غير مدعوم | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 58 | IndexedDB غير متاح: لا يمكن تسجيل وصول Push أثناء إغلاق التطبيق. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 60 | واجهات الإشعارات وعامل الخدمة وPush متاحة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 61 | لم يُحدد | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 61 | مدعوم | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 61 | غير مدعوم | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 67 | على iPhone/iPad لا يعمل Web Push قبل التثبيت على الشاشة الرئيسية والفتح من الأيقونة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 68 | الإصدار | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 69 | وضع العرض | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 72 | التطبيق مثبت ويعمل بوضع standalone على iOS. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 73 | وضع العرض | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 78 | التطبيق مثبت ويعمل بوضع standalone على Android. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 79 | التطبيق يعمل في المتصفح على Android: Push يعمل عادة، لكن التثبيت يضمن السلوك الأفضل. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 81 | التثبيت ليس شرطاً لإشعارات الويب على هذا النظام. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 85 | المتصفح لا يدعم عوامل الخدمة: لا استقبال Push. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 87 | لا تسجيل لعامل الخدمة على /firebase-messaging-sw.js. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 88 | التسجيلات | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 91 | عامل الخدمة مسجّل لكنه ليس في حالة active بعد. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 92 | الحالة | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 95 | عامل الخدمة مسجّل ونشط، لكنه لم يردّ على رسالة التشخيص (نسخة منشورة قديمة؟). | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 96 | النطاق | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 97 | الرد | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 100 | عامل الخدمة مسجّل ونشط ويستجيب للرسائل. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 101 | النطاق | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 106 | تعذر جلب ملف عامل الخدمة المنشور للنص. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 107 | الخطأ | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 110 | لم يُقرأ ملف عامل الخدمة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 114 | ملف العامل المنشور يحمل منع التكرار وحارس التكرار وجسر التشخيص. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 115 | الحجم | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 115 | ${(serviceWorker.messagingWorkerSource ?? '').length} محرف | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 117 | ملف العامل المنشور لا يحمل ما تتوقعه الأداة: نسخة قديمة أو ناقصة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 118 | ناقص | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 123 | إعدادات Firebase العامة ناقصة في البناء المنشور: لا يمكن إصدار رمز. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 124 | ناقص | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 124 | مشروع Firebase مرفوض | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 127 | إعدادات Firebase العامة مكتملة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 128 | المشروع | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 133 | مفتاح VAPID العام مضبوط. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 134 | مفتاح VAPID العام غير مضبوط: لا رمز FCM ولا Push. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 138 | لم تُهيّأ Messaging لأن الإذن أو عامل الخدمة غير جاهز. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 138 | لا تُهيّأ Messaging بإعدادات ناقصة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 142 | تم تحميل Firebase Messaging وتهيئته. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 143 | Firebase Messaging غير مدعوم في هذا المتصفح. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 147 | صدر رمز FCM لهذا الجهاز. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 148 | طول الرمز | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 151 | صدر رمز لكنه لا يطابق الشكل المتوقع. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 152 | الطول | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 156 | لم يُطلب رمز في هذا الفحص. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 161 | تعذر فحص الأجهزة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 163 | لا جهاز نشطاً مسجّلاً لهذا الحساب في device_tokens. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 164 | الصفوف | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 167 | توجد أجهزة نشطة، لكن هذا التثبيت بلا معرّف محلي فلا يمكن مطابقته. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 168 | الأنشطة | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 171 | أجهزة الحساب موجودة، لكن هذا التثبيت تحديداً غير مسجّل: لن يصل إشعاره. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 172 | التثبيت | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 173 | الأنشطة | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 176 | هذا التثبيت مسجّل ونشط في device_tokens. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 177 | التثبيت | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 178 | آخر نشاط | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 184 | لا تكرار لتسجيل التثبيت نفسه. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 184 | لا قراءة للأجهزة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 185 | يوجد تكرار في تسجيل التثبيت نفسه — قد يصل الإشعار أكثر من مرة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 186 | التكرار | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 190 | قراءة مهام الإرسال متاحة عبر دالة الأداة الخادمية. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 205 | لا مهام إشعار لهذا الحساب: لا شيء يُقاس. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 206 | توجد مهام فاشلة في الـOutbox: الإرسال توقف عند سبب مسجّل. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 207 | توجد مهام لم تُعالج بعد: العامل قد لا يعمل. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 208 | كل المهام عولجت بنجاح. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 210 | حالات المهام غير مقروءة من الواجهة قبل نشر دالة الأداة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 214 | لا دليل على العامل من الواجهة قبل نشر دالة الأداة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 216 | العامل أنهى مهاماً بنجاح (status = sent). | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 217 | آخر مهمة | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 220 | مهمة قيد المعالجة الآن: العامل يعمل لكن الإنهاء لم يُلاحظ. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 221 | المحاولات | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 224 | لا مهام أنهِيت بعد: لا يمكن الجزم بأن العامل يعمل. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 229 | الجدولة موجودة ولها تشغيل مسجّل. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 230 | آخر تشغيل | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 232 | الجدولة معرّفة لكن لا تشغيل مسجّل: لا عامل يعمل دورياً. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 233 | التفصيل | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.collector.ts | 242 | التثبيت | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 95 | الاتصال بـSupabase والجلسة | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 96 | إذن الإشعارات | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 97 | دعم المتصفح والواجهات | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 98 | تثبيت التطبيق (PWA) | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 99 | تسجيل عامل الخدمة | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 100 | سلامة ملف firebase-messaging-sw.js | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 101 | إعدادات Firebase العامة | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 102 | مفتاح VAPID العام | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 103 | تهيئة Firebase Messaging | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 104 | الحصول على رمز FCM | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 105 | حفظ الجهاز في device_tokens | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 106 | تكرار تسجيل الجهاز | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 107 | قراءة notification_outbox | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 108 | حالات مهام الإرسال | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 109 | عامل الإرسال (push-outbox) | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 110 | الجدولة (Cron) | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 111 | إنشاء حدث اختباري | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 112 | إنشاء مهمة إشعار | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 113 | حفظ المهمة في Outbox | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 114 | التقاط المهمة بواسطة العامل | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 115 | العثور على الجهاز المستهدف | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 116 | إرسال الطلب إلى Firebase | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 117 | استجابة Firebase | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 118 | استقبال Push في عامل الخدمة | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 119 | تنفيذ عرض الإشعار | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 120 | فتح التطبيق بعد الضغط | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 124 | ناجح | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 125 | فاشل | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 126 | تحذير | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 127 | لم يُختبر | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 128 | غير مدعوم | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 129 | بانتظار الجهاز | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 130 | غير مؤكد | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 134 | سليم | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 135 | فيه خلل | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 136 | غير محسوم | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 140 | مؤكد | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 141 | مرجح | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 142 | غير محسوم | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 146 | الواجهة/العميل | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 147 | إعدادات البناء | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 150 | الخادم/العامل | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 151 | الجهاز/النظام | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 152 | إجراء المستخدم | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 156 | إصلاح في الكود | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 157 | إعداد خارجي | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 158 | إجراء من المستخدم | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.config.ts | 159 | تدخل خارجي | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.engine.ts | 35 | غير معروف | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.engine.ts | 36 | غير معروف | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.engine.ts | 61 | لم يُفحص. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.engine.ts | 70 | لم يُفحص. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.engine.ts | 74 | لم يُفحص. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.engine.ts | 82 | لم يُفحص. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.engine.ts | 85 | لم يُفحص. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.engine.ts | 161 | قبول Firebase للطلب لا يثبت وصول الإشعار ولا ظهوره على الجهاز. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.engine.ts | 162 | التطبيق المغلق: الدليل الوحيد المقبول هو حدث يسجّله عامل الخدمة في IndexedDB. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.engine.ts | 163 | السجل المحلي والأحداث تُحذف تلقائياً بعد ${DIAGNOSTICS_RETENTION_DAYS} يوماً. | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.engine.ts | 194 | تعذر جمع بيانات الفحص: ${safeErrorMessage(error)} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.engine.ts | 225 | لم يُطلب إرسال. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.engine.ts | 247 | تعذر تنفيذ الرحلة: ${safeErrorMessage(error)} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.engine.ts | 255 | لم يُجرَّ اختبار عرض محلي. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.engine.ts | 279 | التخزين المركزي: ${persisted.detail} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.engine.ts | 282 | التخزين المركزي: تعذر الحفظ (${safeErrorMessage(error)}). | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.firebase.ts | 79 | لم يُجرَّب الحصول على الرمز. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.firebase.ts | 101 | Firebase Messaging غير مدعوم في هذا المتصفح. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.firebase.ts | 105 | مفتاح VAPID العام غير مضبوط. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.firebase.ts | 109 | لا تسجيل لعامل الخدمة لطلب الرمز. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.firebase.ts | 132 | الرمز العائد لا يطابق الشكل المتوقع لرمز FCM. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.permissions.ts | 13 | ممنوح | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.permissions.ts | 14 | مرفوض | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.permissions.ts | 15 | لم يُطلب بعد | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.permissions.ts | 16 | غير مدعوم | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.permissions.ts | 55 | غير معروف | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.permissions.ts | 75 | غير معروف | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.permissions.ts | 132 | تعذر تحديد إصدار iOS من User-Agent. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.permissions.ts | 138 | إصدار ${input.iosVersion.toFixed(1)} لا يدعم Web Push (المطلوب 16.4 أو أحدث). | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.permissions.ts | 144 | إصدار ${input.iosVersion.toFixed(1)} يدعم Web Push. | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.permissions.ts | 149 | التطبيق يعمل بوضع standalone بعد التثبيت. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.permissions.ts | 150 | التطبيق ليس مثبتاً على الشاشة الرئيسية: لا Push على iOS قبل التثبيت. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.permissions.ts | 156 | وضع standalone دليل قوي على الفتح من الأيقونة، لكنه لا يثبته قطعياً من داخل الصفحة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.permissions.ts | 157 | لا يمكن اختبار الفتح من أيقونة الشاشة الرئيسية قبل التثبيت. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.permissions.ts | 161 | إذن الإشعارات ممنوح. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.permissions.ts | 163 | إذن الإشعارات مرفوض من إعدادات النظام. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.permissions.ts | 165 | لم يُطلب الإذن بعد، ولا يُطلب قبل التثبيت. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.permissions.ts | 167 | واجهة الإشعارات غير متاحة في هذا المتصفح. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.permissions.ts | 171 | عامل الخدمة مسجّل ونشط. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.permissions.ts | 172 | لا عامل خدمة نشط: لا يمكن استقبال Push. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.permissions.ts | 175 | يوجد رمز FCM صالح لهذا الجهاز. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.permissions.ts | 176 | لم يُحصل على رمز FCM في هذا الفحص. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 45 | اختبار إشعارات آني | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 46 | إشعار تشخيصي بلا محتوى خاص. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 97 | تعذر طلب الاختبار: ${safeErrorMessage(error)} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 108 | لم يُجرَّ اختبار عرض محلي. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 119 | لم يُجرَّ اختبار عرض محلي. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 132 | لم يُنفَّذ الاختبار. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 137 | تعذر الاختبار المحلي: ${safeErrorMessage(error)} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 144 | اختبار محلي داخل عامل الخدمة: لا يمر عبر Firebase ولا يثبت وصول Push. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 165 | الوقت | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 166 | الوسم | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 167 | التفصيل | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 184 | أُنشئ حدث اختباري بمعرّف ${journey.diagnosticId}. | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 185 | المعرّف | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 191 | لم يُنشأ حدث اختباري في هذه الجولة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 201 | وُجد ${snapshot.devices.activeCount} جهازاً نشطاً يمكن الإرسال إليه. | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 202 | الأجهزة النشطة | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 208 | لا جهاز نشطاً مسجّلاً: العامل لا يجد جهازاً للإرسال. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 209 | الأجهزة النشطة | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 214 | لم تُطلب مهمة إشعار من الخادم في هذه الجولة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 219 | دالة الاختبار الخادمية غير منشورة: لا مسار لإنشاء مهمة إشعار اختبارية. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 224 | فشل إنشاء المهمة: ${journey.send.error \|\| journey.send.detail} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 227 | توقفت الرحلة قبل هذه المرحلة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 235 | اختبار مباشر إلى الجهاز المصرح به: لا يمر عبر notification_outbox. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 245 | أرسلت الدالة الاختيارية الطلب إلى Firebase لجهاز واحد مصرح به. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 247 | المرجع | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 248 | الجهاز مصرّح | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 248 | نعم | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 248 | غير مؤكد | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 255 | قبل Firebase الطلب (قبول الطلب لا يعني وصول الإشعار ولا ظهوره). | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 256 | الحالة | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 263 | رفض مسار الاختبار الإرسال: ${journey.send.error \|\| 'بلا رسالة'} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 270 | رفض Firebase الطلب: ${journey.send.error \|\| 'بلا رسالة'} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 271 | الحالة | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 278 | لا حالة إرسال مؤكدة من الدالة الاختيارية. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 285 | لا استجابة Firebase مسجّلة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 294 | أنشأ الخادم مهمة إشعار اختبارية. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 295 | المهمة | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 301 | المهمة محفوظة في notification_outbox. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 302 | الحالة | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 312 | التقط العامل المهمة (تغيّرت حالتها من pending). | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 313 | الحالة | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 319 | المهمة ما زالت pending: العامل لم يلتقطها في زمن الفحص. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 320 | الحالة | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 328 | أرسل العامل الطلب إلى Firebase. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 329 | المهام | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 335 | Firebase قبل الطلب (قبول الطلب لا يعني وصول الإشعار). | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 336 | الحالة | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 343 | توقف الإرسال قبل نجاح الطلب. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 350 | فشل الإرسال بسبب مسجّل في المهمة: ${journey.send.error \|\| 'بلا رسالة'} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 351 | الحالة | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 358 | لم يصل الإرسال بعد: المهمة لم تُنهَ. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 365 | لا استجابة Firebase بعد. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 376 | سجّل عامل الخدمة استقبال حدث Push. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 384 | الاختبار المحلي لا يمر عبر Firebase: وصول Push الحقيقي لم يُختبر. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 385 | التفصيل | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 392 | لم يصل دليل استقبال Push خلال المهلة. قد يكون التطبيق مغلقاً أو الاشتراك غير صالح. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 393 | الانتظار | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 393 | ${Math.round(journey.waitedMs / 1000)} ثانية | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 400 | لم تُرسل مهمة، فلا شيء يُنتظر. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 410 | نفّذ عامل الخدمة showNotification. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 418 | فشل تنفيذ showNotification داخل عامل الخدمة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 426 | نفّذ العامل العرض في اختبار محلي (بلا Firebase). | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 427 | التفصيل | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 435 | لم يُثبت العرض: ${journey.displayTest.detail} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 436 | لم يُسجَّل أي تنفيذ لعرض الإشعار. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 446 | سُجّل الضغط على الإشعار وفتح المسار. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 453 | لم يُضغط الإشعار بعد: فتح المسار غير مثبت. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.push.ts | 462 | على iOS بلا تثبيت لا يوجد Push خارج التطبيق: الحالة غير قابلة للاختبار هنا. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.report.ts | 43 | ${total} مللي ثانية | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.report.ts | 45 | ${seconds} ثانية | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.report.ts | 78 | # Aani Notification Diagnostics — فحص نظام الإشعارات | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.report.ts | 80 | - المعرّف: ${report.id} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.report.ts | 81 | - معرّف الاختبار: ${report.diagnosticId} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.report.ts | 82 | - الوقت: ${formatDateTime(report.startedAt)} ← ${formatDateTime(report.finishedAt)} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.report.ts | 83 | - المدة: ${formatDuration(report.durationMs)} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.report.ts | 84 | - النتيجة: ${verdictLabel(report.verdict)} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.report.ts | 85 | - الجهاز: ${report.platform.os} · ${report.platform.browser} ${report.platform.browserVersion} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.report.ts | 86 | - وضع العرض: ${report.platform.displayMode} · HTTPS: ${report.platform.secureContext ? 'نعم' : 'لا'} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.report.ts | 87 | - الإذن: ${report.permission} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.report.ts | 89 | ## المراحل | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.report.ts | 98 | ## الأسباب (بالدليل) | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.report.ts | 100 | - لا سبب مسجّل من الأدلة المتاحة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.report.ts | 107 |  - دليل: ${evidence} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.report.ts | 109 |  - الإصلاح (${fixScopeLabel(cause.fixScope)}): ${cause.fix} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.report.ts | 110 |  - الملف: ${cause.file} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.report.ts | 113 | - آخر مرحلة ناجحة: ${stageLabel(report.lastSuccess)} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.report.ts | 114 | - أول مرحلة غير مكتملة: ${stageLabel(report.firstFailure)} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.report.ts | 115 | - الأسرار المحذوفة من التقرير: ${report.redactions} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.security.ts | 8 | [محذوف] | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.security.ts | 55 | خطأ بلا رسالة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.service-worker.ts | 74 | منع تكرار الإشعار | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.service-worker.ts | 75 | حارس التكرار | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.service-worker.ts | 76 | جسر التشخيص | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.service-worker.ts | 101 | لم يُجرَّب الاتصال بعامل الخدمة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.service-worker.ts | 117 | تعذر قراءة التسجيلات: ${safeErrorMessage(error)} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.service-worker.ts | 123 | تعذر جلب ملف العامل: HTTP ${response.status} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.service-worker.ts | 128 | تعذر جلب ملف العامل: ${safeErrorMessage(error)} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.service-worker.ts | 139 | لا عامل خدمة مسجّلاً للمسار المطلوب. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.service-worker.ts | 144 | ردّ عامل الخدمة على رسالة التشخيص. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.service-worker.ts | 147 | لم يردّ عامل الخدمة: النسخة المنشورة قد لا تحمل جسر التشخيص بعد. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.service-worker.ts | 152 | تعذر اختبار العامل: ${safeErrorMessage(error)} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.service-worker.ts | 164 | المتصفح لا يدعم عامل الخدمة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.service-worker.ts | 172 | لا عامل خدمة مسجّلاً للمسار المطلوب: لا عرض اختباري. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.service-worker.ts | 180 | عامل الخدمة نفّذ showNotification وأعلن النتيجة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.service-worker.ts | 183 | رفض عامل الخدمة العرض: ${safeErrorMessage(reply.error)} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.service-worker.ts | 185 | لم يعُد عامل الخدمة بأي نتيجة خلال المهلة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.service-worker.ts | 187 | تعذر تنفيذ العرض الاختباري: ${safeErrorMessage(error)} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 32 | قاعدة البيانات غير مهيأة: تعذر التحقق من الصلاحية. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 41 | الحساب في قائمة مسؤولي الأداة (تحقق خادمي). | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 41 | الحساب ليس في قائمة مسؤولي الأداة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 51 | الحساب مؤسس (تحقق خادمي قائم). | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 51 | الحساب ليس مؤسساً ولا في قائمة مسؤولي الأداة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 57 | تعذر التحقق من الصلاحية: ${safeErrorMessage(own.error)} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 60 | تعذر التحقق من الصلاحية: ${safeErrorMessage(error)} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 85 | قاعدة البيانات غير مهيأة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 86 | لا جلسة نشطة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 94 | تعذر قراءة device_tokens: ${safeErrorMessage(error)} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 116 | قراءة ${rows.length} صفاً (${active.length} نشطاً) بصلاحية المستخدم نفسه. | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 123 | تعذر قراءة device_tokens: ${safeErrorMessage(error)} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 145 | قاعدة البيانات غير مهيأة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 152 | دالة فحص الجدولة غير منشورة (ملف SQL الأداة لم يُطبَّق). | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 153 | تعذر قراءة الجدولة: ${safeErrorMessage(error)} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 158 | لا بيانات جدولة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 162 | لا تفصيل. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 166 | تعذر قراءة الجدولة: ${safeErrorMessage(error)} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 177 | قراءة notification_outbox تحتاج دالة أداة خادمية: الجدول بلا أي سياسة RLS للمستخدم. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 182 | قاعدة البيانات غير مهيأة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 183 | لا جلسة نشطة. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 190 | دالة قراءة Outbox غير منشورة (ملف SQL الأداة لم يُطبَّق): الحالات غير مقروءة من هنا. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 191 | تعذر قراءة notification_outbox: ${safeErrorMessage(error)} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 195 | أعاد الخادم نتيجة فارغة لقراءة Outbox. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 209 | قراءة ${recent.length} مهمة حديثة عبر دالة الأداة الخادمية. | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 215 | تعذر قراءة notification_outbox: ${safeErrorMessage(error)} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 255 | قاعدة البيانات غير مهيأة: تقرير محلي فقط. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 262 | تعذر التحقق من الجلسة قبل الحفظ: ${safeErrorMessage(session.error)} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 265 | تعذر التحقق من الجلسة قبل الحفظ: ${safeErrorMessage(error)} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 268 | لا جلسة موثقة: لا حفظ مركزي (سياسات RLS تتطلب معرّف المستخدم). | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 275 | جدول التقارير المركزي غير منشور (ملف SQL الأداة لم يُطبَّق): حفظ محلي فقط. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 278 | رفضت سياسة RLS حفظ التقرير لهذا الحساب: ${safeErrorMessage(error)} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 280 | تعذر حفظ التقرير مركزياً: ${safeErrorMessage(error)} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 282 | حُفظ التقرير مركزياً ومحلياً. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/diagnostics.supabase.ts | 284 | تعذر حفظ التقرير مركزياً: ${safeErrorMessage(error)} | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| modules/notification-diagnostics/edge/notification-diagnostics-test.ts | 184 | العامل يبني حمولة FCM من حقول معروفة ولا يمرّر diagnostic_id: لا تُنسب أي نتيجة استقبال إلى هذا التشغيل. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/edge/notification-diagnostics-test.ts | 213 | اختبار إشعارات آني | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/edge/notification-diagnostics-test.ts | 213 | إشعار تشخيصي بلا محتوى خاص. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/edge/notification-diagnostics-test.ts | 218 | اختبار إشعارات آني | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/edge/notification-diagnostics-test.ts | 219 | إشعار تشخيصي بلا محتوى خاص. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/edge/notification-diagnostics-test.ts | 239 | قبل FCM الطلب. الوصول والظهور يحتاج حدثاً من عامل الخدمة، ولا يُدَّعى هنا. | — | notifications | ثابت | الملف غير محوَّل |  |
| modules/notification-diagnostics/edge/notification-diagnostics-test.ts | 240 | رفض FCM الطلب (HTTP ${fcmResponse.status}). | — | notifications | ديناميكي (template) | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 119 | منح تجريبي عبر لوحة الإدارة | — | admin | ثابت | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 152 | تعذر التحقق من صلاحية المؤسس: ${(error as Error).message} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 180 | السجل المالي | — | admin | ثابت | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 181 | عمليات الشحن | — | admin | ثابت | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 182 | الاستردادات | — | admin | ثابت | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 183 | الاشتراكات | — | admin | ثابت | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 184 | الحملات الترويجية | — | admin | ثابت | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 185 | إجراءات المسؤول | — | admin | ثابت | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 200 | الإجماليات المالية | — | admin | ثابت | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 221 | حزم الشحن: ${(res.error as Error).message} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 225 | حزم الاشتراك: ${(res.error as Error).message} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 229 | حزم الترويج: ${(res.error as Error).message} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 260 | غير مصرح لك بالدخول إلى لوحة إدارة Sandbox. هوية المؤسس تُثبت من جلسة موثقة وصلاحية خادم فقط. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 281 | تم منح ${res.amount} عملة تجريبية | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 286 | منح تجريبي عبر لوحة الإدارة | — | admin | ثابت | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 289 | فشل المنح | — | admin | ثابت | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 292 | خطأ غير متوقع أثناء المنح: ${(error as Error).message} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 306 | تم الاسترداد التجريبي | — | admin | ثابت | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 309 | فشل الاسترداد | — | admin | ثابت | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 312 | خطأ غير متوقع أثناء الاسترداد: ${(error as Error).message} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 321 | معرف المستخدم مطلوب لتفعيل الاشتراك | — | admin | ثابت | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 338 | تم تفعيل الاشتراك التجريبي | — | admin | ثابت | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 341 | فشل التفعيل | — | admin | ثابت | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 344 | خطأ غير متوقع أثناء التفعيل: ${(error as Error).message} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 358 | تم إلغاء الاشتراك التجريبي | — | admin | ثابت | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 361 | فشل الإلغاء | — | admin | ثابت | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 364 | خطأ غير متوقع أثناء الإلغاء: ${(error as Error).message} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 381 | تم تجديد الاشتراك التجريبي | — | admin | ثابت | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 384 | فشل التجديد | — | admin | ثابت | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 387 | خطأ غير متوقع أثناء التجديد: ${(error as Error).message} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 396 | معرف المستخدم مطلوب لإنشاء الحملة | — | admin | ثابت | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 400 | معرف الهدف (المنشور/الريل) مطلوب لإنشاء الحملة | — | admin | ثابت | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 417 | تم إنشاء الحملة الترويجية التجريبية | — | admin | ثابت | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 420 | فشل إنشاء الحملة | — | admin | ثابت | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 423 | خطأ غير متوقع أثناء إنشاء الحملة: ${(error as Error).message} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 437 | انتهت الحملة: ${res.status} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 440 | فشل إنهاء الحملة | — | admin | ثابت | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 443 | خطأ غير متوقع أثناء إنهاء الحملة: ${(error as Error).message} | — | admin | ديناميكي (template) | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 464 | بيئة تجريبية معزولة تمامًا عن الإنتاج؛ لا بوابة دفع حقيقية، ولا أرصدة أو شعبية حقيقية. | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 466 | {/* أداة تشخيص الإشعارات: صفحة مستقلة معزولة، وصلاحيتها تُحسم في الخادم. */} | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 468 | فحص نظام الإشعارات (أداة تشخيص مستقلة) | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 533 | نعم | — | admin | ثابت | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 533 | لا | — | admin | ثابت | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 545 | استرداد تجريبي من لوحة الإدارة | — | admin | ثابت | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 548 | استرداد | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 562 | {pkg.coins} عملة | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 589 | {pkg.coins_price} عملة × {pkg.duration_days} يوم | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 593 | تفعيل | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 625 | إلغاء | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 628 | تجديد | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 666 | {pkg.coins_price} عملة × {pkg.duration_days} يوم | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 674 | إنشاء حملة | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 706 | إنهاء | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 708 | فشل تجريبي | — | admin | ثابت | الملف غير محوَّل |  |
| pages/AdminSandbox.tsx | 709 | فشل | — | admin | ثابت (JSX) | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 60 | متصفحك لا يدعم تحديد الموقع تلقائياً. افتح التسجيل من متصفح حديث يسمح بالوصول إلى الموقع. | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 81 | تعذر استخراج اسم المدينة من موقعك. تأكد من اتصال الإنترنت ثم أعد المحاولة. | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 86 | تعذر استخراج اسم المدينة من موقعك. تأكد من اتصال الإنترنت ثم أعد المحاولة. | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 89 | لا يمكن إنشاء الحساب دون السماح بتحديد الموقع. اسمح بالوصول إلى الموقع في المتصفح ثم أعد المحاولة. | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 215 | جارٍ إكمال تسجيل الدخول عبر Google… | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 337 | إعدادات Supabase غير مكتملة في Secrets. | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 346 | نحدد موقعك تلقائياً الآن لضبط مدينتك — اسمح بالوصول إلى الموقع عند طلب المتصفح لإكمال التسجيل. | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 374 | تعذر حفظ المدينة المستخرجة من الموقع: | — | auth | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/AuthPage.tsx | 383 | [signup] تعذر إكمال التسجيل بعد إنشاء الحساب: | — | auth | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/AuthPage.tsx | 388 | تم إنشاء الحساب. افتح رسالة التفعيل التي أرسلناها إلى بريدك الإلكتروني، ثم سجّل الدخول. | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 394 | اسم المستخدم مستخدم بالفعل. اختر اسمًا آخر ثم حاول مجددًا. | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 396 | رابط التفعيل غير مسموح في إعدادات Supabase. أضف نطاق الموقع المنشور إلى Auth ثم URL Configuration ثم Redirect URLs. | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 398 | تعذر إنشاء ملف الحساب. جرّب اسم مستخدم آخر، وإذا استمر الخطأ فتحقق من تطبيق مخطط profiles ومشغّل إنشاء الحساب في Supabase. | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 400 | حدث خطأ في الاتصال. حاول مرة أخرى. | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 414 | أدخل المعرف وكلمة المرور. | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 426 | الدخول بالهاتف يتطلب حماية CAPTCHA غير المضبوطة بعد. استخدم البريد أو اسم المستخدم في الوقت الحالي. | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 429 | أكمل تحقق الأمان (CAPTCHA) ثم أعد المحاولة. | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 453 | الدخول باسم المستخدم يتطلب حماية CAPTCHA غير المضبوطة بعد. استخدم البريد في الوقت الحالي. | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 456 | أكمل تحقق الأمان (CAPTCHA) ثم أعد المحاولة. | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 470 | بيانات تسجيل الدخول غير صحيحة. | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 480 | تعذر إكمال تسجيل الدخول. حاول مرة أخرى. | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 497 | المعرف أو كلمة المرور غير صحيحة. | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 499 | حدث خطأ في الاتصال. حاول مرة أخرى. | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 513 | قناة الدعم لم تُضبط بعد. ستظهر وسيلة التواصل هنا بعد تفعيلها. | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 517 | تواصل مع دعم آني Aani | — | auth | ثابت | الملف غير محوَّل | قالب بريد/رابط |
| pages/AuthPage.tsx | 518 | مرحباً فريق دعم آني،\n\nأود التواصل بخصوص: \n\n---\n\nمعلومات حسابي (إن وجدت):\n- البريد الإلكتروني: \n- اسم المستخدم: \n\nوصف المشكلة/الاست | — | auth | ثابت | الملف غير محوَّل | قالب بريد/رابط |
| pages/AuthPage.tsx | 533 | كن حاضراً. | — | auth | ثابت (JSX) | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 534 | كن أنت. | — | auth | ثابت (JSX) | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 546 | إنشاء حساب سريع | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 546 | تسجيل الدخول السريع | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 563 | تعذر المتابعة باستخدام Google. حاول مرة أخرى. | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 570 | المتابعة عبر Google | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 570 | الدخول باستخدام Google | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 577 | تسجيل الدخول عبر Apple غير مفعّل حالياً. | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 582 | تعذر المتابعة باستخدام Apple. حاول مرة أخرى. | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 588 | المتابعة عبر Apple | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 588 | الدخول باستخدام Apple | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 595 | {/* نفس حقول إكمال تسجيل Google: مكوّن واحد مشترك، بقواعد اسم | — | auth | ثابت (JSX) | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 596 | المستخدم الجديدة (1–32) والموافقة المحددة افتراضياً. */} | — | auth | ثابت (JSX) | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 616 | أدخل بريدك الإلكتروني | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 631 | أدخل كلمة المرور | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 644 | جاري إنشاء الحساب... | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 644 | إنشاء حساب | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 649 | لديك حساب؟ | — | auth | ثابت (JSX) | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 663 | إخفاء التسجيل الاحتياطي | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 663 | التسجيل الاحتياطي | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 668 | نموذج التسجيل الاحتياطي | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 672 | رقم الهاتف أو اسم المستخدم أو البريد الإلكتروني | — | auth | ثابت (JSX) | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 680 | 07701234567 أو username أو email@example.com | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 696 | أدخل كلمة المرور | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 709 | تعذر تحميل تحقق الأمان. تحقّق من اتصالك بالإنترنت وأعد المحاولة، أو استخدم البريد أو اسم المستخدم. | — | auth | ثابت (JSX) | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 715 | الدخول بالهاتف أو باسم المستخدم يحتاج CAPTCHA غير مضبوطة في هذا البناء. استخدم البريد في الوقت الحالي. | — | auth | ثابت (JSX) | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 728 | جاري تسجيل الدخول... | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 728 | تسجيل الدخول | — | auth | ثابت | الملف غير محوَّل |  |
| pages/AuthPage.tsx | 734 | جديد هنا؟ | — | auth | ثابت (JSX) | الملف غير محوَّل |  |
| pages/FeedPage.tsx | 237 | {/* مؤشر السحب الدائري القديم أُزيل: السحب للتحديث يبدأ التحديث الفعلي، | — | feed | ثابت (JSX) | الملف غير محوَّل |  |
| pages/FeedPage.tsx | 238 | ومؤشر Ani المتحرك الموحّد في Shell يظهر أثناءه وحده. */} | — | feed | ثابت (JSX) | الملف غير محوَّل |  |
| pages/FeedPage.tsx | 249 | إعادة المحاولة | — | feed | ثابت (JSX) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 293 | فيديو | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 293 | صوتية | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 297 | مكالمة مكتملة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 298 | تم رفض المكالمة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 299 | خط مشغول | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 300 | مكالمة فائتة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 332 | تسجيل الصوت غير مدعوم في هذا المتصفح. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 473 | [messages] تعذر تشغيل/تحميل الرسالة الصوتية: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 534 | تعذر تشغيل الرسالة الصوتية، اضغط لإعادة المحاولة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 534 | إيقاف الرسالة الصوتية | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 534 | تشغيل الرسالة الصوتية | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 548 | موضع الرسالة الصوتية | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 549 | ${formatVoiceDuration(currentTimeMs)} من ${formatVoiceDuration(totalDurationMs)} | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 645 | 1 ساعة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 646 | 5 ساعات | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 647 | 10 ساعات | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 648 | 24 ساعة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 649 | 7 أيام | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 650 | إيقاف المؤقت | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 653 | إيقاف التشغيل | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 654 | 24 ساعة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 655 | 7 أيام | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 656 | 90 يوماً | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 729 | تعذر الاتصال بالخادم. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 739 | [messages] تعذر جلب الرسائل المخفية: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 937 | تعذر تحميل الرسائل. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 958 | تعذر متابعة صفحات الرسائل القديمة. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 998 | قيد الإرسال | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 998 | قيد الإرسال | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1001 | تعذر الإرسال | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1001 | تعذر الإرسال | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1004 | تمت القراءة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1004 | تمت القراءة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1007 | تم التوصيل | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1007 | تم التوصيل | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1009 | تم الإرسال | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1009 | تم الإرسال | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1033 | ابدأ محادثة جديدة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1045 | ملصق | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1046 | رسالة صوتية | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1048 | مكالمة ${callLogModeLabel(callLog.mode)} · ${formatVoiceDuration(callLog.durationSeconds * 1000)} | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1050 | سجل مكالمة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1051 | مستند: ${documentMessage.name} | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1052 | موقع: ${locationMessage.note} | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1052 | موقع | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1056 | صورة مؤقتة · تم الفتح | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1056 | صورة مؤقتة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1057 | صور | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1057 | صورة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1058 | مشاركة منشور | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1059 | رد على قصة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1060 | أشار إليك في قصة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1061 | أرسل قصة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1062 | رسالة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1063 | أنت: ${preview} | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1078 | ملصق | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1079 | رسالة صوتية | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1081 | مكالمة ${callLogModeLabel(callLog.mode)} · ${formatVoiceDuration(callLog.durationSeconds * 1000)} | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1083 | سجل مكالمة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1084 | مستند: ${documentMessage.name} | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1085 | موقع: ${locationMessage.note} | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1085 | موقع | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1088 | صورة مؤقتة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1089 | صور | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1089 | صورة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1090 | مشاركة منشور | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1091 | رد على قصة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1092 | أشار إليك في قصة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1093 | أرسل قصة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1094 | رسالة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1121 | الآن | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1122 | ${elapsedMinutes}د | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1124 | ${elapsedHours}س | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1126 | ${elapsedDays}ي | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1137 | ${bytes} بايت | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1138 | ${(bytes / 1024).toFixed(1)} كيلوبايت | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1139 | ${(bytes / (1024 * 1024)).toFixed(1)} ميغابايت | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1656 | [messages] تعذر تحديث حالة القراءة: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 1658 | [messages] تعذر تحديث حالة القراءة: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 1695 | [messages] تعذر تنظيف الرسائل المؤقتة المنتهية: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 1710 | [messages] تعذر تحديث حالة التوصيل: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 1712 | [messages] تعذر تحديث حالة التوصيل: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 1724 | [messages] تعذر تحديث حالة توصيل رسائل القائمة: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 1730 | [messages] تعذر تحديث حالة توصيل رسائل القائمة: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 1757 | [messages] تعذر تحديث حالة توصيل رسائل القائمة: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 1918 | [messages] تعذر تحميل حالات طلبات المراسلة: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 1951 | هذا الحساب غير متوفر | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 1952 | هذا الحساب غير متوفر | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 2026 | [messages] تعذر تحميل قائمة المحادثات: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 2027 | تعذر تحميل المحادثات الآن. حاول مرة أخرى. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 2080 | [messages] تعذر جلب تفاعلات الرسائل: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 2232 | [messages] تعذر جلب المحادثة: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 2237 | [messages] تعذر جلب المحادثة: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 2242 | [messages] تعذر تطبيق تفاعلات الرسائل: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 2318 | [messages] تعذر تحميل رسائل أقدم: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 2322 | [messages] تعذر تحميل رسائل أقدم: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 2360 | [messages] تعذر حذف ملفات الصورة المؤقتة: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 2362 | [messages] تعذر حذف ملفات الصورة المؤقتة: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 2370 | [messages] تعذر تحديث حالة الصورة المؤقتة على الخادم: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 2650 | [messages] تعذر إرسال حدث ${event}: | — | messages | ديناميكي (template) | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 2653 | [messages] تعذر إرسال حدث ${event}: | — | messages | ديناميكي (template) | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 2970 | [messages] تعذر إرسال حدث مؤجل ${item.event}: | — | messages | ديناميكي (template) | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 2973 | [messages] تعذر إرسال حدث مؤجل ${item.event}: | — | messages | ديناميكي (template) | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 2995 | [messages] تعذر الاتصال بقناة المحادثة (${status}): | — | messages | ديناميكي (template) | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 3434 | [messages] تعذر البحث عن حسابات للمراسلة: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 3436 | تعذر البحث عن الحسابات الآن. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 3505 | صيغة التسجيل الصوتي غير مدعومة على هذا الجهاز. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 3560 | [messages] تعذر تجهيز الرسالة الصوتية على الخادم: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 3562 | لم يُسجَّل صوت. أعد التسجيل. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 3563 | تعذر تجهيز الرسالة الصوتية. التسجيل محفوظ ويمكنك إعادة المحاولة. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 3570 | [messages] رُفع تسجيل M4A مباشرة إلى ImageKit بعد تعذر التحويل على الخادم. | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 3573 | بيانات الرسالة الصوتية كبيرة جداً. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 3603 | [messages] تعذر إرسال الرسالة الصوتية: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 3604 | تعذر إرسال الرسالة الصوتية. تحقق من الاتصال وحاول مرة أخرى. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 3636 | تسجيل الصوت غير مدعوم في هذا المتصفح. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 3683 | تعذر تسجيل الصوت. تحقق من إذن الميكروفون. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 3699 | صيغة التسجيل الصوتي غير مدعومة على هذا الجهاز. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 3704 | لم يتم تسجيل صوت. اضغط مطولاً على الميكروفون ثم حاول مرة أخرى. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 3718 | [messages] تعذر بدء التسجيل الصوتي: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 3720 | يرجى السماح بالوصول إلى الميكروفون من إعدادات المتصفح لإرسال البصمة الصوتية | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 3721 | } else if (isCurrentSession && error instanceof Error && /غير مدعوم/.test(error.message)) { | — | messages | ثابت (JSX) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 3724 | تعذر بدء التسجيل الصوتي. حاول مرة أخرى وتحقق من إعدادات المتصفح. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 3732 | افتح محادثة مقبولة واتصل بالإنترنت لتسجيل رسالة صوتية. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 3817 | لا يمكن تعديل هذا النوع من الرسائل. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 3840 | تم تعديل الرسالة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 3842 | [messages] تعذر تعديل الرسالة: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 3843 | تعذر تعديل الرسالة. تأكد من تطبيق صلاحيات تعديل الرسائل في Supabase. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 3886 | [messages] تعذر إرسال الرسالة: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 3890 | تعذر إرسال الرسالة. تحقق من الاتصال وحاول مرة أخرى. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 3899 | تعذر إرسال الملصق. تحقق من قبول طلب المراسلة والاتصال. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 3904 | بيانات الملصق كبيرة جداً. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 3920 | [messages] تعذر إرسال الملصق: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 3921 | تعذر إرسال الملصق. تحقق من الاتصال وحاول مرة أخرى. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4041 | قاعدة البيانات غير مهيأة. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4063 | تم قبول طلب المراسلة ونقل المحادثة إلى الرسائل | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4065 | تم رفض طلب المراسلة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4069 | [messages] تعذر تحديث طلب المراسلة: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 4070 | تعذر تحديث الطلب. تأكد من تطبيق ترحيل طلبات المراسلة في Supabase. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4080 | قاعدة البيانات غير مهيأة. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4097 | تم حذف المحادثة نهائياً | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4099 | [messages] تعذر حذف طلب المراسلة المرفوض: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 4100 | تعذر حذف المحادثة. تأكد من تطبيق ترحيل طلبات المراسلة في Supabase. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4129 | [messages] تعذر تحميل مدة المحادثة المؤقتة: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 4148 | [messages] تعذر تحميل مؤقت المحادثات العام: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 4195 | قاعدة البيانات غير مهيأة. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4220 | تمت إعادة إرسال العنصر | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4223 | [messages] تعذرت إعادة إرسال العنصر: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 4224 | تعذرت إعادة إرسال العنصر. تحقق من الاتصال وحاول مجدداً. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4251 | قاعدة البيانات غير مهيأة. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4262 | تم إيقاف مؤقت الرسائل | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4262 | تم تحديث مؤقت المحادثة للرسائل الجديدة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4264 | [messages] تعذر تحديث مؤقت المحادثة: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 4265 | تعذر تحديث المؤقت. تأكد من تطبيق تحديث الرسائل المؤقتة في Supabase. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4274 | قاعدة البيانات غير مهيأة. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4284 | تم إيقاف المؤقت العام | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4284 | تم تطبيق المؤقت العام على الرسائل الجديدة في جميع المحادثات | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4286 | [messages] تعذر تحديث مؤقت المحادثات العام: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 4287 | تعذر تحديث المؤقت العام. تحقق من تطبيق تحديث الرسائل في قاعدة البيانات. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4331 | تم إلغاء تثبيت المحادثة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4331 | تم تثبيت المحادثة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4343 | تم إلغاء أرشفة المحادثة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4343 | تمت أرشفة المحادثة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4349 | قاعدة البيانات غير مهيأة. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4359 | تم كتم المحادثة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4359 | تم إلغاء كتم المحادثة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4362 | تعذر إلغاء كتم المحادثة. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4362 | تعذر كتم المحادثة. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4376 | قاعدة البيانات غير مهيأة. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4380 | هل تريد حظر ${name}؟ سيُمنع الحساب من التواصل معك. | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4394 | تم حظر الحساب | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4396 | [messages] تعذر حظر الحساب: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 4397 | تعذر حظر الحساب. تحقق من تطبيق تحديث إجراءات مشاهدي الستوري. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4404 | ما سبب الإبلاغ عن ${name}؟ | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4408 | اكتب سبباً للإبلاغ عن الحساب. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4412 | يجب ألا يتجاوز سبب البلاغ 1000 حرف. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4425 | سبق أن أبلغت عن هذا الحساب. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4429 | تم إرسال البلاغ لمراجعة الحساب. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4431 | [messages] تعذر إرسال بلاغ الحساب: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 4432 | تعذر إرسال البلاغ. تحقق من تطبيق تحديث إجراءات مشاهدي الستوري. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4442 | قاعدة البيانات غير مهيأة. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4470 | تم حذف المحادثة لدى الجميع | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4470 | تم حذف المحادثة من قائمتك | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4472 | [messages] تعذر حذف المحادثة: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 4473 | تعذر حذف المحادثة. تأكد من تطبيق تحديث أدوات المحادثات في Supabase. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4520 | قاعدة البيانات غير مهيأة. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4566 | [messages] تعذر تحديث تفاعل الرسالة بعد إعادة المحاولة: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 4581 | ${callLogOutcomeLabel(callLog.outcome)} · مكالمة ${callLogModeLabel(callLog.mode)} | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4583 | سجل مكالمة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4585 | رسالة صوتية | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4587 | صورة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4589 | ملصق | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4591 | مستند: ${documentMessage.name} | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4593 | موقع: ${locationMessage.latitude}, ${locationMessage.longitude}${locationMessage.note ?  | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4597 | مشاركة منشور | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4599 | أشار إليك في قصة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4600 | أرسل قصة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4605 | تم نسخ الرسالة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4607 | [messages] تعذر نسخ الرسالة: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 4608 | تعذر النسخ. اسمح بالوصول إلى الحافظة وحاول مرة أخرى. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4615 | قاعدة البيانات غير مهيأة. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4618 | ما سبب الإبلاغ عن هذه الرسالة؟ | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4622 | اكتب سبباً للإبلاغ عن الرسالة. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4626 | يجب ألا يتجاوز سبب البلاغ 1000 حرف. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4640 | تم إرسال بلاغ الرسالة للمراجعة. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4644 | سبق أن أبلغت عن هذه الرسالة. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4649 | [messages] تعذر الإبلاغ عن الرسالة: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 4660 | قاعدة البيانات غير مهيأة. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4664 | يمكن لمرسل الرسالة فقط حذفها لدى الجميع. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4693 | تم حذف الرسالة لدى الجميع | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4693 | تم حذف الرسالة من محادثتك | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4695 | [messages] تعذر حذف الرسالة: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 4696 | تعذر حذف الرسالة. تأكد من تطبيق تحديث تفاعلات الرسائل في Supabase. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4724 | لا يمكن أن تتجاوز الرسالة 4000 حرفاً. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4728 | قاعدة البيانات غير مهيأة. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4746 | [messages] تعذر إرسال الرسالة الجماعية إلى حساب: | — | messages | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/MessagesPage.tsx | 4754 | أُرسلت الرسالة إلى ${sentCount} وتعذر إرسالها إلى ${failedIds.length}. يمكنك إعادة المحاولة للمحددين. | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4756 | تم إرسال الرسالة إلى ${sentCount} من المتابعين المتبادلين. | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4796 | ابحث | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4797 | ابحث في المحادثات | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4800 | مسح البحث | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4808 | خيارات الرسائل | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4819 | قائمة الحساب | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4857 | أقسام الرسائل | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4933 | عرض قصة ${displayName(conversation.profile)} | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4950 | متصل الآن | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4973 | مثبتة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4974 | مكتومة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 4986 | رسالة غير مقروءة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5015 | العودة إلى قائمة الرسائل | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5039 | اتصال صوتي أو فيديو | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5047 | خيارات المحادثة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5062 | ابحث في المحادثة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5063 | ابحث في رسائل المحادثة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5077 | النتيجة السابقة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5078 | النتيجة التالية | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5079 | إغلاق البحث | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5233 | رسالة محذوفة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5238 | رسالة محذوفة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5246 | لم تعد هذه الرسالة متاحة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5288 | أشرت إلى صديق في قصتك | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5288 | تمت الإشارة إليك | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5350 | مكالمة ${callLogModeLabel(callLogMessage.mode)} | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5350 | سجل مكالمة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5352 | بيانات المكالمة غير متاحة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5356 | المدة {formatVoiceDuration(callLogMessage.durationSeconds * 1000)} | — | messages | ثابت (JSX) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5363 | إعادة الاتصال، مكالمة ${callLogModeLabel(callLogMessage.mode)} | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5465 | أرسل لك قصة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5474 | تفاعلات الرسالة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5480 | ${emoji}، ${reactions.length} تفاعل | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5504 | جارٍ رفع الصور | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5504 | تم رفع الصور | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5510 | صورة مرسلة ${index + 1} | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5520 | جارٍ رفع الصور | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5549 | إجراء طلب المراسلة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5580 | حذف المحادثة | — | messages | ثابت (JSX) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5585 | قبول | — | messages | ثابت (JSX) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5588 | رفض | — | messages | ثابت (JSX) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5597 | طلب المراسلة بانتظار القبول. لا يمكنك إرسال رسائل أخرى الآن. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5598 | تم رفض طلب المراسلة؛ لا يمكنك إرسال رسائل في هذه المحادثة. | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5637 | جارٍ التحويل... | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5637 | إعادة المحاولة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5645 | حذف | — | messages | ثابت (JSX) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5658 | إلغاء التعديل | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5692 | إلغاء الرد | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5698 | تسجيل رسالة صوتية | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5703 | إلغاء التسجيل الصوتي | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5704 | إلغاء التسجيل | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5712 | الميكروفون | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5712 | جارٍ التسجيل | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5721 | التسجيل نشط | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5728 | المرفقات | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5759 | عدّل رسالتك... | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5759 | اكتب رسالة... | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5760 | تعديل الرسالة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5760 | اكتب رسالة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5770 | إيموجي وملصقات | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5782 | اضغط مطولاً لتسجيل رسالة صوتية | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5783 | اضغط مطولاً لتسجيل رسالة صوتية | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5789 | اختيار صورة أو التقاط صورة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5797 | حفظ التعديل | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5797 | إرسال الرسالة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5798 | حفظ التعديل | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5888 | خيارات المحادثة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5909 | إجراءات المحادثة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5949 | العودة إلى خيارات المحادثة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5981 | معاينة عنصر مشترك | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5981 | عرض الوسائط | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5981 | عرض المشاركات | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5988 | العودة إلى المعرض | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5988 | إغلاق المعرض | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 5995 | إعادة إرسال العنصر | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6001 | الانتقال إلى الرسالة الأصلية | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6007 | معاينة الوسائط | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6007 | معاينة المشاركة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6007 | عرض الوسائط | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6007 | عرض المشاركات | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6014 | معاينة فيديو مشترك | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6016 | معاينة صورة مشتركة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6036 | معاينة فيديو مشترك | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6036 | معاينة صورة مشتركة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6045 | صورة مشتركة في المحادثة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6090 | إغلاق | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6138 | جارٍ الإرسال... | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6138 | إرسال | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6173 | تفاعلات سريعة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6181 | تفاعل ${emoji} | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6192 | فتح منتقي الإيموجي الكامل | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6205 | خيارات حذف الرسالة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6205 | إجراءات الرسالة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6242 | يمكن الإبلاغ عن رسائل الطرف الآخر فقط | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6263 | يمكن لمرسل الرسالة فقط حذفها لدى الجميع | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6321 | إجراءات محادثة ${displayName(conversationContext.conversation.profile)} | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6327 | إلغاء التثبيت | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6327 | تثبيت | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6331 | إلغاء الأرشفة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6331 | أرشفة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6335 | إلغاء الكتم | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6335 | كتم | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6401 | إغلاق | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6409 | ابحث عن حساب | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6456 | إغلاق | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6497 | إغلاق | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6550 | اكتب رسالتك... | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6551 | نص الرسالة الجماعية | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6558 | إرسال الرسالة الجماعية | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6561 | جارٍ الإرسال... | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6561 | إرسال | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6581 | إغلاق | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6616 | إغلاق | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6657 | إلغاء أرشفة ${displayName(conversation.profile)} | — | messages | ديناميكي (template) | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6658 | إلغاء الأرشفة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6661 | تم إلغاء أرشفة المحادثة | — | messages | ثابت | الملف غير محوَّل |  |
| pages/MessagesPage.tsx | 6674 | {/* واجهة تشخيص مؤقتة: تُعرض فقط عند تفعيل ?aaniDiagnostic — لا تظهر للمستخدمين العاديين. */} | — | messages | ثابت (JSX) | الملف غير محوَّل |  |
| pages/MfaChallengePage.tsx | 73 | أدخل الرمز المكوّن من ستة أرقام من تطبيق المصادقة (Google Authenticator أو Apple Passwords أو ما يعادلهما). | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| pages/MfaChallengePage.tsx | 94 | جارٍ التحقق... | — | common | ثابت | الملف غير محوَّل |  |
| pages/MfaChallengePage.tsx | 94 | تحقق | — | common | ثابت | الملف غير محوَّل |  |
| pages/MfaChallengePage.tsx | 99 | فقدت جهاز المصادقة؟ | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| pages/MfaChallengePage.tsx | 104 | تسجيل الخروج | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| pages/OnboardingPage.tsx | 149 | جارٍ التحقق من توفر الاسم… | — | onboarding | ثابت | الملف غير محوَّل |  |
| pages/OnboardingPage.tsx | 221 | لا يوجد ملف شخصي بعد. حفظ هذا النموذج ينشئه ببياناتك. | — | onboarding | ثابت (JSX) | الملف غير محوَّل |  |
| pages/OnboardingPage.tsx | 259 | إخفاء كلمة المرور | — | onboarding | ثابت | الملف غير محوَّل |  |
| pages/OnboardingPage.tsx | 259 | إظهار كلمة المرور | — | onboarding | ثابت | الملف غير محوَّل |  |
| pages/OnboardingPage.tsx | 276 | جارٍ الحفظ… | — | onboarding | ثابت | الملف غير محوَّل |  |
| pages/OnboardingPage.tsx | 276 | حفظ ومتابعة | — | onboarding | ثابت | الملف غير محوَّل |  |
| pages/ProfilePage.tsx | 208 | تعذر فتح الصورة على هذا الجهاز. اختر صورة JPEG أو PNG. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 239 | استغرق تجهيز الصورة وقتاً طويلاً. جرّب صورة JPEG أو PNG أصغر. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 258 | تعذر تجهيز الصورة. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 262 | تعذر تجهيز الصورة. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 333 | صورة ${alt} | — | profile | ديناميكي (template) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 340 | صورة ${alt} | — | profile | ديناميكي (template) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 345 | إغلاق معاينة الصورة | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 363 | المنشورات | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 375 | الفيديو | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 385 | إعادات النشر | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 394 | المنشورات المشار فيها | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 405 | تبويبات الملف الشخصي | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 458 | المنشور | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 459 | المجموعة | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 460 | القصة | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 570 | لا جلسة؛ لم يُحفظ موضع الوردة. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 582 | حُفظ موضع الوردة وحجمها. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 944 | معرف المستخدم غير متوفر | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 995 | تعذر جلب المنشورات المشار فيها | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 1050 | تعذر تحميل المنشورات المشار فيها. أعد المحاولة. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 1117 | [profile] تعذر تحميل إعداد إخفاء الستوري: | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد | سجل تقني (console) |
| pages/ProfilePage.tsx | 1119 | [profile] تعذر تحميل إعداد إخفاء الستوري القديم: | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد | سجل تقني (console) |
| pages/ProfilePage.tsx | 1154 | [profile stories] تعذر تحميل قصص الملف الشخصي: | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد | سجل تقني (console) |
| pages/ProfilePage.tsx | 1163 | [profile stories] تعذر تحميل قصص الملف الشخصي: | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد | سجل تقني (console) |
| pages/ProfilePage.tsx | 1326 | تعذر تحميل بيانات الحساب. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 1372 | [profile settings] تعذر تحميل قائمة الحظر: | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد | سجل تقني (console) |
| pages/ProfilePage.tsx | 1384 | [profile settings] تعذر تحميل الحسابات المخفية عن القصص: | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد | سجل تقني (console) |
| pages/ProfilePage.tsx | 1386 | [profile settings] تعذر تحميل الحسابات المخفية القديمة: | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد | سجل تقني (console) |
| pages/ProfilePage.tsx | 1403 | [profile settings] تعذر تحميل الحسابات: | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد | سجل تقني (console) |
| pages/ProfilePage.tsx | 1404 | تعذر تحميل بيانات الحسابات. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 1508 | عدد المجموعات أكبر من الحد الذي يمكن تحميله. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 1513 | تعذر تحميل مجموعات أبرز القصص كاملة. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 1532 | عدد قصص أبرز القصص أكبر من الحد الذي يمكن تحميله. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 1552 | [profile highlights] تعذر تحميل المجموعات: | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد | سجل تقني (console) |
| pages/ProfilePage.tsx | 1553 | تعذر تحميل مجموعات القصص: ${collectionsError.message} | — | profile | ديناميكي (template) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 1556 | [profile highlights] تعذر تحميل قصص أبرز القصص: | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد | سجل تقني (console) |
| pages/ProfilePage.tsx | 1557 | تعذر تحميل قصص أبرز القصص: ${highlightsError.message} | — | profile | ديناميكي (template) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 1665 | سيتمكن هذا الحساب من رؤية قصصك مجدداً. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 1665 | لن يتمكن هذا الحساب من رؤية قصصك. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 1667 | [profile] تعذر تحديث إخفاء الستوري: | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد | سجل تقني (console) |
| pages/ProfilePage.tsx | 1668 | تعذر تحديث إعداد إخفاء الستوري. شغّل سكريبت إعدادات الملف الشخصي في Supabase ثم أعد المحاولة. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 1676 | هل تريد حظر ${displayName(person)}؟ سيؤدي ذلك إلى إلغاء المتابعة ومنع التواصل. | — | profile | ديناميكي (template) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 1688 | تم حظر الحساب وإلغاء المتابعة. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 1691 | [profile] تعذر حظر الحساب: | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد | سجل تقني (console) |
| pages/ProfilePage.tsx | 1692 | تعذر حظر الحساب. تأكد من تطبيق تحديث الحظر في Supabase. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 1710 | تم إلغاء الحظر. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 1713 | [profile] تعذر إلغاء الحظر: | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد | سجل تقني (console) |
| pages/ProfilePage.tsx | 1714 | تعذر إلغاء الحظر. حاول مرة أخرى. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 1738 | سبق أن أبلغت عن هذا الحساب. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 1741 | تم إرسال البلاغ لمراجعته. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 1743 | [profile] تعذر إرسال بلاغ الحساب: | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد | سجل تقني (console) |
| pages/ProfilePage.tsx | 1744 | تعذر إرسال البلاغ. تأكد من تطبيق جداول البلاغات في Supabase. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 1756 | تعذر تحديث خصوصية الحساب | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 1764 | أصبح الحساب خاصاً | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 1764 | أصبح الحساب عاماً | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 1774 | تعذر تحديث خيار إظهار المشاهدات | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 1782 | تم تفعيل إظهار المشاهدات | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 1782 | تم إخفاء المشاهدات | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 1849 | تعذر تحميل رقم الهاتف والموقع الإلكتروني. حاول مرة أخرى. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 1973 | حُفظ رقم الدخول بالهاتف. يمكنك الدخول به مع كلمة مرور الحساب — بلا رمز SMS. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 1999 | حُذف رقم الدخول بالهاتف. يمكنك إضافته مجدداً في أي وقت. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2014 | لا يوجد بريد مؤكد لهذا الحساب لإرسال رابط التحقق. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2024 | أرسلنا رابط تحقق إلى بريد الحساب. افتح الرابط لتعيين كلمة المرور. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2026 | تعذر إرسال رابط التحقق. حاول مرة أخرى. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2047 | اختر كلمة مرور من ${MIN_PASSWORD_LENGTH} أحرف على الأقل. | — | profile | ديناميكي (template) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2051 | كلمتا المرور الجديدتان غير متطابقتين. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2055 | أدخل كلمة المرور الحالية للتحقق. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2064 | تعذر تحديد طريقة التحقق من الحساب. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2074 | تعذر التحقق من هوية الحساب نفسه. لم تُغيَّر كلمة المرور. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2079 | تعذر تأكيد الجلسة الحالية. لم تُغيَّر كلمة المرور. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2087 | تم تحديث كلمة المرور. جلستك ما زالت قائمة. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2089 | تعذر تحديث كلمة المرور. تحقق من كلمة المرور الحالية. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2101 | تعذر تعطيل الحساب الآن. لم يتغيّر شيء؛ حاول مجددًا. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2108 | تم تعطيل الحساب مؤقتاً، لكن تعذر إلغاء تسجيل هذا الجهاز من الإشعارات ولم تُنهَ الجلسة. أعد المحاولة. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2114 | تم تعطيل الحساب مؤقتاً وإنهاء الجلسات الأخرى. سجّل الدخول مجدداً لإعادة تفعيله. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2117 | تعذر تعطيل الحساب مؤقتاً. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2124 | حذف | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2131 | تعذر حذف الحساب. لم يُحذف الحساب ولم تُحذف وسائطه؛ حاول مجددًا أو تواصل مع الدعم. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2133 | تعذر حذف الحساب. لم يُحذف الحساب ولم تُحذف وسائطه؛ حاول مجددًا أو تواصل مع الدعم. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2141 | تم حذف الحساب، لكن تعذر إنهاء الجلسة المحلية. أعد تحميل الصفحة. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2145 | تم حذف الحساب نهائياً وإدراج وسائطه في طابور الحذف. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2150 | تعذر حذف الحساب. لم يُحذف الحساب ولم تُحذف وسائطه؛ حاول مجددًا أو تواصل مع الدعم. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2167 | تم إلغاء حظر الحساب. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2169 | [profile settings] تعذر إلغاء الحظر: | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد | سجل تقني (console) |
| pages/ProfilePage.tsx | 2170 | تعذر إلغاء الحظر. طبّق تحديث إعدادات الخصوصية في Supabase ثم حاول مجدداً. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2193 | تم إلغاء إخفاء القصص عن الحساب. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2193 | تم إلغاء كتم المحادثة. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2195 | [profile settings] تعذر إلغاء كتم/إخفاء الحساب: | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد | سجل تقني (console) |
| pages/ProfilePage.tsx | 2196 | تعذر إلغاء إخفاء القصص. حاول مرة أخرى. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2213 | تعذر تسجيل الخروج من هذا الجهاز. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2226 | أُرسل هذا البلاغ؛ غيّر الوصف لإرسال بلاغ جديد. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2231 | اكتب وصفاً للمشكلة (5 أحرف على الأقل). | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2235 | الوصف أطول من 2000 حرف. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2240 | صيغة الصورة غير مدعومة (JPEG أو PNG أو WebP فقط). | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2244 | حجم الصورة يتجاوز 5 ميغابايت. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2252 | يلزم تسجيل الدخول لإرسال بلاغ. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2265 | تعذّر رفع الصورة؛ لم يُرسل البلاغ. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2273 | تعذّر إرسال البلاغ؛ أعد المحاولة. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2276 | أُرسل البلاغ، وحالته الآن: جديد. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2280 | تعذّر إرسال البلاغ. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2311 | اختر صورة بصيغة JPEG أو PNG أو HEIC. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2336 | تعذر تجهيز الصورة. جرّب صورة أخرى. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2386 | انتظر انتهاء تجهيز الصورة قبل الحفظ. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2390 | اعتمد قصاصة الصورة الشخصية أو ألغِها قبل الحفظ. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2394 | اتصال قاعدة البيانات غير متاح. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2402 | أدخل اسماً لا يتجاوز 120 حرفاً. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2411 | أدخل تاريخ ميلاد صالحاً. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2472 | لم يُرجِع رفع ${kind === 'avatar' ? 'الصورة الشخصية' : 'الغلاف'} رابطاً صالحاً للملف. | — | profile | ديناميكي (template) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2491 | [profile] فشل رفع الصورة: | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد | سجل تقني (console) |
| pages/ProfilePage.tsx | 2492 | خطأ غير معروف | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2493 | if (/تجهيز توقيع\|imagekit-auth\|تسجيل الدخول/i.test(msg)) { | — | profile | ثابت (JSX) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2494 | تعذر الاتصال بخدمة الرفع. تأكد من تسجيل الدخول وحاول مرة أخرى. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2495 | } else if (/فشل رفع\|upload\|imagekit/i.test(msg)) { | — | profile | ثابت (JSX) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2496 | فشل رفع الصورة إلى خدمة التخزين. تحقق من اتصالك وحاول مرة أخرى. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2497 | } else if (/حجم\|كبيرة\|large/i.test(msg)) { | — | profile | ثابت (JSX) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2498 | حجم الصورة يتجاوز الحد المسموح. اختر صورة أصغر. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2499 | } else if (/رابط صالح/i.test(msg)) { | — | profile | ثابت (JSX) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2500 | فشل الرفع: لم يُستلم رابط صحيح من خدمة التخزين. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2502 | فشل رفع الصورة: ${msg} | — | profile | ديناميكي (template) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2542 | لم يتم تحديث ملفك الشخصي في قاعدة البيانات. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2545 | لم يتم تأكيد حفظ رابط الصورة الشخصية. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2548 | لم يتم تأكيد حفظ رابط الغلاف. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2565 | تم حفظ تعديلات الملف الشخصي. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2567 | تم حفظ بقية التعديلات، لكن موضع الغلاف لم يُحفظ لعدم توفر أعمدته في قاعدة البيانات. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2577 | [profile] تعذر حفظ تعديلات الملف الشخصي: | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد | سجل تقني (console) |
| pages/ProfilePage.tsx | 2580 | const isUploadError = saveError.message && /تجهيز توقيع\|imagekit-auth\|تسجيل الدخول\|فشل رفع\|upload\|imagekit\|حجم.*كبيرة\|large\|رابط صالح/i.test | — | profile | ثابت (JSX) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2583 | اسم المستخدم مستخدم بالفعل. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2585 | تعذر حفظ بيانات الملف الجديدة. طبّق ترحيل بيانات الملف الشخصي في Supabase ثم حاول مجدداً. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2586 | } else if (/لم يتم (تحديث\|تأكيد حفظ)/.test(saveError.message \|\| '')) { | — | profile | ثابت (JSX) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2589 | تعذر حفظ تعديلات الملف الشخصي. حاول مرة أخرى. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2611 | اتصال قاعدة البيانات غير متاح. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2620 | [profile] تعذر حفظ ترتيب المحتوى: | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد | سجل تقني (console) |
| pages/ProfilePage.tsx | 2622 | طبّق ترحيل إعادة ترتيب محتوى الملف الشخصي في Supabase أولاً. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2623 | تعذر حفظ الترتيب الجديد. حاول مرة أخرى. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2625 | تم حفظ الترتيب الجديد. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2629 | [profile] تعذر حفظ ترتيب المحتوى: | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد | سجل تقني (console) |
| pages/ProfilePage.tsx | 2630 | تعذر حفظ الترتيب الجديد. تحقق من الاتصال ثم حاول مرة أخرى. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2654 | اتصال قاعدة البيانات غير متاح. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2666 | [profile] تعذر حفظ ترتيب قصص المجموعة: | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد | سجل تقني (console) |
| pages/ProfilePage.tsx | 2668 | طبّق ترحيل إعادة ترتيب قصص أبرز القصص في Supabase أولاً. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2669 | تعذر حفظ ترتيب القصص. حاول مرة أخرى. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2671 | تم حفظ ترتيب القصص. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2675 | [profile] تعذر حفظ ترتيب قصص المجموعة: | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد | سجل تقني (console) |
| pages/ProfilePage.tsx | 2676 | تعذر حفظ ترتيب القصص. تحقق من الاتصال ثم حاول مرة أخرى. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2686 | نُقل ${PROFILE_REORDER_LABELS[kind]} إلى الموضع ${index + 1} من ${nextIds.length}. | — | profile | ديناميكي (template) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2888 | إغلاق | — | profile | ثابت (JSX) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2899 | العودة إلى البحث | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2923 | اختيار صورة الغلاف | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2924 | اختيار الصورة الشخصية | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2938 | جارٍ الحفظ… | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2938 | جارٍ تجهيز الصورة… | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2938 | حفظ | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2949 | معاينة صورة الغلاف | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2953 | تغيير صورة الغلاف | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2953 | إضافة صورة غلاف | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2958 | معاينة الصورة الشخصية | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2959 | تغيير الصورة الشخصية | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2959 | إضافة صورة شخصية | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2966 | أدخل اسمك | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2978 | اكتب نبذة عنك... | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2982 | أضف وظيفتك | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2983 | إظهار الوظيفة في الملف الشخصي العام | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2989 | أضف مدينتك | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2990 | إظهار المدينة في الملف الشخصي العام | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 2997 | إظهار تاريخ الميلاد في الملف الشخصي العام | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3003 | أضف رقم هاتفك | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3004 | إظهار رقم الهاتف في الملف الشخصي العام | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3011 | إظهار الموقع الإلكتروني في الملف الشخصي العام | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3018 | إظهار الرقم التأسيسي في الملف الشخصي العام | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3026 | جارٍ تحميل رقم الهاتف والموقع الإلكتروني… | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3027 | تعذر تحميل رقم الهاتف والموقع الإلكتروني. لا يمكن تعديلهما الآن حفاظاً على القيم المحفوظة. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3034 | إعادة المحاولة | — | profile | ثابت (JSX) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3047 | إخفاء الترتيب | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3047 | تعديل المنشورات | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3051 | إعادة ترتيب القصص والمنشورات | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3068 | قصص ${reorderStoriesCollection.title} | — | profile | ديناميكي (template) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3102 | {/* تعويض ارتفاع الشريط الثابت في تدفق الصفحة: نفس ارتفاع الشريط بالضبط */} | — | profile | ثابت (JSX) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3110 | وسم الشعبية | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3135 | {/* كتلة واحدة في الشريط نفسه: شعار آني الرسمي ← فاصل عمودي ← اسم المستخدم */} | — | profile | ثابت (JSX) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3137 | {/* إطار قصّ حول الرمز الأبيض وحده (176 130 160 244 في 512×512) فلا يبقى فراغ كبير */} | — | profile | ثابت (JSX) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3148 | حفظ تعديلات الملف الشخصي | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3148 | المزيد من خيارات الملف الشخصي | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3154 | جارٍ الحفظ... | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3154 | تم | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3163 | خيارات الملف الشخصي | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3170 | إلغاء إخفاء الستوري | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3170 | إخفاء الستوري عن هذا الشخص | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3207 | أضف تفاصيل تساعدنا في مراجعة البلاغ | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3211 | جارٍ الإرسال… | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3211 | إرسال البلاغ | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3408 | اكتب تفاصيل المشكلة هنا... | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3479 | غير مضاف | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3490 | جارٍ التحميل... | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3494 | تعذر التحميل | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3495 | غير مضاف | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3503 | قبل الدخول بالهاتف، عيّن كلمة مرور للحساب من «تعيين كلمة مرور احتياطية» (حسابات Google/Apple). | — | profile | ثابت (JSX) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3511 | تغيير كلمة المرور | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3511 | تعيين كلمة مرور احتياطية | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3536 | غير متاح | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3537 | جارٍ الإرسال... | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3537 | إرسال رابط التحقق | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3556 | جارٍ الحفظ... | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3556 | تحديث كلمة المرور | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3560 | لا تملك كلمة المرور الحالية؟ أرسل رابط تحقق إلى البريد | — | profile | ثابت (JSX) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3573 | جارٍ تحميل الجلسة... | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3573 | الجلسة صالحة حتى ${new Date(currentSessionExpiry * 1000).toLocaleString('ar')} | — | profile | ديناميكي (template) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3573 | تعذر قراءة بيانات الجلسة الحالية. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3577 | جارٍ تسجيل الخروج... | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3577 | تسجيل الخروج من هذا الجهاز | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3586 | خاص — يتطلب متابعة مقبولة لعرض المحتوى | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3586 | عام — يمكن للجميع رؤية المحتوى العام | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3588 | خصوصية الحساب | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3595 | أيقونة العين وعدد المشاهدات ظاهرة على منشوراتك للجميع | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3595 | أيقونة العين وعدد المشاهدات مخفيان عن الجميع | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3597 | إظهار المشاهدات | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3612 | إلغاء الحظر يعيد إمكانية التواصل وفق إعدادات الحساب. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3612 | تظهر هنا الحسابات المكتومة في الرسائل أو المخفية عنها قصصك. | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3622 | جارٍ... | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3622 | إلغاء الحظر | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3622 | جارٍ... | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3622 | إلغاء الكتم | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3693 | جارٍ تسجيل الخروج... | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3693 | تسجيل الخروج | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3725 | جارٍ الحفظ... | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3725 | حفظ الرقم | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3745 | جارٍ التعطيل... | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3745 | تعطيل مؤقتاً | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3761 | حذف | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3761 | جارٍ الحذف... | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3761 | حذف نهائياً | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3791 | {/* مساحة رأس الملف: مرجع ثابت لإحداثيات الوردة النسبية (الغلاف + الاسم) */} | — | profile | ثابت (JSX) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3827 | اختيار صورة غلاف جديدة | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3827 | إضافة صورة غلاف | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3838 | {/* طبقة رسم الحدود للحركة السينمائية: داخل stacking context مساحة الرأس | — | profile | ثابت (JSX) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3839 | (isolation: isolate) بعد الغلاف وقبل صف الصورة الشخصية (z-20)، فتقع | — | profile | ثابت (JSX) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3840 | فوق الغلاف وتحت الصورة الشخصية تماماً؛ مثبَّتة بلا أثر في التدفق ولا | — | profile | ثابت (JSX) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3841 | في القياسات، وتُزال وحدها بعد انتهاء الحركة. */} | — | profile | ثابت (JSX) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3850 | عرض قصص ${displayName(person)} | — | profile | ديناميكي (template) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3894 | تغيير الصورة الشخصية | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3894 | إضافة صورة شخصية | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3903 | {/* مرساة الاسم: يُقاس إليها الموضع الافتراضي للوردة والالتقاط الذكي */} | — | profile | ثابت (JSX) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3927 | {/* الترتيب الافتراضي: الاسم ← شارة التوثيق ← وسام الوردة */} | — | profile | ثابت (JSX) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3951 | جارٍ... | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3951 | إلغاء الحظر | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3967 | إرسال رسالة | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3974 | {/* حساب خاص لا يتابعه المشاهد: تُخفى الإحصاءات وقائمتا المتابعة معاً، | — | profile | ثابت (JSX) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 3975 | فلا يبقى سوى المعلومات العامة وزر «طلب متابعة». */} | — | profile | ثابت (JSX) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 4002 | معلومات الملف الشخصي | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 4030 | الرقم التأسيسي | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 4075 | لا تُعرض المنشورات والريلز والقصص وأبرز القصص إلا للمتابعين الذين وافق صاحب الحساب على طلبهم. | — | profile | ثابت (JSX) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 4122 | إعادة المحاولة | — | profile | ثابت (JSX) | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/ProfilePage.tsx | 4227 | اقتصاص الصورة الشخصية | — | profile | ثابت | الملف محوَّل — نص لم يُحوَّل بعد |  |
| pages/QiPurchasesPage.tsx | 14 | → العودة إلى الملف الشخصي | — | payments | ثابت (JSX) | الملف غير محوَّل |  |
| pages/ReelsPage.tsx | 70 | [reels] تعذر تحميل الريلز: | — | reels | ثابت | الملف غير محوَّل | سجل تقني (console) |
| pages/ReelsPage.tsx | 370 | إعادة المحاولة | — | reels | ثابت (JSX) | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 54 | ٠ | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 54 | ١ | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 54 | ٢ | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 54 | ٣ | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 54 | ٤ | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 55 | ٥ | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 55 | ٦ | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 55 | ٧ | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 55 | ٨ | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 55 | ٩ | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 56 | ۰ | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 56 | ۱ | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 56 | ۲ | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 56 | ۳ | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 56 | ۴ | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 57 | ۵ | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 57 | ۶ | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 57 | ۷ | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 57 | ۸ | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 57 | ۹ | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 66 | ا | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 67 | ه | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 68 | ي | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 69 | و | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 81 | ا | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 81 | أ | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 81 | إ | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 81 | آ | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 82 | ه | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 82 | ة | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 83 | ي | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 83 | ى | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 84 | و | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 84 | ؤ | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 246 | تعذر الاتصال بالحسابات الآن. | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 329 | تعذر تحميل الحسابات. حاول مرة أخرى. | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 390 | ابحث عن الاسم أو اسم المستخدم... | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 391 | ابحث عن الاسم أو اسم المستخدم | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 397 | بحث عن الحسابات | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 413 | مسح الكل | — | search | ثابت (JSX) | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 441 | حذف ${displayName(profile)} من سجل البحث | — | search | ديناميكي (template) | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 442 | حذف من سجل البحث | — | search | ثابت | الملف غير محوَّل |  |
| pages/SearchPage.tsx | 461 | إعادة المحاولة | — | search | ثابت (JSX) | الملف غير محوَّل |  |
| pages/legal.tsx | 20 | سياسة الخصوصية | — | common | ثابت | الملف غير محوَّل |  |
| pages/legal.tsx | 22 | يستخدم التطبيق بيانات الحساب والملف الشخصي والمحتوى الذي تنشئه لتقديم ميزات آني الاجتماعية، مثل المنشورات والرسائل والإشعارات. تُحفظ بيانات  | — | common | ثابت | الملف غير محوَّل |  |
| pages/legal.tsx | 23 | لا تشارك كلمة مرورك مع الآخرين، وتجنّب نشر معلومات شخصية لا ترغب في إتاحتها. استخدم أدوات الخصوصية والإبلاغ داخل التطبيق عند الحاجة. | — | common | ثابت | الملف غير محوَّل |  |
| pages/legal.tsx | 24 | الرسائل الخاصة بين المستخدمين ليست متاحة للمراجعة البشرية العادية أو للتصفح العام، ولا توجد قائمة محادثات خاصة يفتحها المشرفون، ولا يفتح الط | — | common | ثابت | الملف غير محوَّل |  |
| pages/legal.tsx | 31 | شروط الخدمة | — | common | ثابت | الملف غير محوَّل |  |
| pages/legal.tsx | 33 | باستخدام آني، توافق على احترام حقوق الآخرين وعدم نشر محتوى غير قانوني أو مضلل أو مسيء، وعدم محاولة تعطيل الخدمة أو الوصول غير المصرح به إلى  | — | common | ثابت | الملف غير محوَّل |  |
| pages/legal.tsx | 34 | أنت مسؤول عن المحتوى الذي تنشره وعن حماية بيانات الدخول إلى حسابك. قد تتغير الميزات أو تتوقف مؤقتاً لأعمال الصيانة أو لأسباب أمنية. | — | common | ثابت | الملف غير محوَّل |  |
| pages/legal.tsx | 44 | هذه معلومات عامة داخل التطبيق وليست استشارة قانونية. راجع الشروط المحدثة عند نشرها رسمياً. | — | common | ثابت | الملف غير محوَّل |  |
| pages/legal.tsx | 77 | العودة | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 21 | مواصفات الفيديو النهائية الموحدة (تُطبَّق على كل المسارات — الضغط المحلي، | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 22 | المرور، المسار الاحتياطي، والمعالجة الخادمية): MP4 + H.264 + AAC عند وجود | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 23 | صوت، أقصى ضلع 1280 (بلا تكبير)، 30fps كحد نهائي، Fast Start، وضمن حد الحجم. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 69 | حجم الملف يتجاوز الحد الأقصى المسموح (24 ميغابايت). اختر مقطعاً أقصر أو ملفاً أصغر. | — | common | ثابت | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 76 | الفيديو لا يحتوي على مسار صوتي. | — | common | ثابت | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 131 | (${entry.savingPct}% توفير) في ${Math.round(metric.durationMs)}ms — ${metric.outcome} | — | common | ديناميكي (template) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 183 | أُلغيت العملية. | — | common | ثابت | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 187 | الرابط الأساسي للوسائط بلا معاملات تحويل (?tr=) ولا هاشتاغ تعديل (#t= / #crop=). | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 188 | الرابطان المتفقاان بعد التطبيع يُعدّان الملف نفسه — لا يُعد اختلاف ?tr= أو #t= اختلافاً. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 201 | حساب معدل بت الفيديو وفق المدة والميزانية الحجمية: | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 202 | (حجم الهدف × 8) ÷ المدة − مساحة الصوت − هامش الحاوية، ضمن نطاق [500k, 4.5M]. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 203 | هذا حد جودة تشغيل وليس حجماً ثابتاً؛ الحجم الفعلي يُفحص بعد الترميز ويُعاد المحاولة بمعدل أدنى عند التجاوز. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 223 | مسح FourCC لترميزات MP4 (مدخلات stsd داخل moov): يتحقق فعلياً من وجود | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 224 | ترميز فيديو H.264 (avc1) بدل الاعتماد على امتداد الملف أو وجود ftyp وحده. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 225 | الصوت اختياري (فيديو صامت مشروع). دالة صرفة قابلة للاختبار بلا متصفح. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 239 | carry = text.slice(-3); // تغطية العلامات الممتدة عبر حدود القطع | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 254 | وجود صندوق إعداد الترميز داخل sample entry نفسه (avcC للـ H.264، | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 255 | esds للـ AAC، hvcC للـ HEVC) — دليل بنيوي على مسار فعلي قابل للفك، | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 256 | لا مجرد FourCC عابر في البيانات. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 307 | يحلل بايتات MP4 ويستخرج المسارات الفعلية من شجرة الصناديق: | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 308 | ftyp في المقدمة → moov → trak → mdia → minf → stbl → stsd → | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 309 | sample entries (الترميز + صندوق الإعداد داخل المدخل). | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 310 | دالة صرفة قابلة للاختبار بلا متصفح ولا شبكة. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 340 | يبحث عن صندوق إعداد الترميز داخل نطاق sample entry نفسه: ترويسة صندوق | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 341 | صحيحة (حجم معقول ضمن حدود المدخل + النوع المتوقع). الصناديق الثابتة قبل | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 342 | الأبناء تختلف بين الأنواع (78 بايت للفيديو، 28 للصوت) فالمسح داخل المدخل | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 343 | وحده أدق من افتراض إزاحة ثابتة، وحدود المدخل تمنع الإيجابيات الخاطئة. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 430 | size = end - offset; // الصندوق الأخير يمتد حتى نهاية النطاق | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 433 | end) break; // صندوق غير مكتمل في هذه القطعة | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 453 | قرار المرور دون إعادة ترميز من التحليل البنيوي: | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 454 | - مسار فيديو avc1/avc3 مع صندوق إعداد avcC إلزامي. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 455 | - كل مسار صوتي إن وُجد يجب أن يكون AAC (mp4a + esds). | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 456 | - أي ترميز آخر (HEVC، Opus، ...) أو بنية غير قابلة للتحقق → رفض. | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 502 | تحقق حقيقي من ملف MP4 قبل السماح بالمرور دون إعادة ترميز: | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 503 | 1) صندوق ftyp في المقدمة (حاوية MP4 صالحة) | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 504 | 2) قراءة الصناديق العليا حتى إيجاد moov (قد يقع بعد mdat ضخم — نقرأ | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 505 | ترويسات الصناديق فقط ونقفز فوق البيانات، لا مسح بايتات عمياء) | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 506 | 3) تحليل شجرة moov: مسارات فيديو H.264 (avc1/avc3 مع صندوق avcC) | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 507 | وكل مسار صوتي AAC (mp4a مع esds) | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 508 | أي ملف لا يمكن التحقق من مواصفاته → false (إعادة معالجة أو رفض، لا مرور أعمى). | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 529 | size = file.size - offset; // الصندوق الأخير يمتد حتى نهاية الملف | — | common | ثابت (JSX) | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 609 | تعذر قراءة الصورة. | — | common | ثابت | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 615 | تعذر فك ترميز الصورة. | — | common | ثابت | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 720 | تعذر تجهيز مساحة ضغط الصورة. | — | common | ثابت | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 778 | تعذر ضغط الصورة. | — | common | ثابت | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 876 | [mediaCompressor] تعذر تحميل mediabunny — سيُستخدم المسار الاحتياطي. | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| utils/mediaCompressor.ts | 965 | [mediaCompressor] تعذر تحميل مُرمِّز AAC الاحتياطي — سيُعتمد ترميز النظام. | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| utils/mediaCompressor.ts | 1009 | [mediaCompressor] تعذر ضغط الفيديو محلياً — سيُرفع ملف MP4 صغير (≤6MB) بعد تحقق بنيوي للحاوية والمسارات (avc1+avcC / mp4a+esds). | — | common | ثابت | الملف غير محوَّل | سجل تقني (console) |
| utils/mediaCompressor.ts | 1033 | تعذر ضغط الفيديو على متصفحك (يتطلب WebCodecs). لا يمكن رفع الملفات الكبيرة غير المضغوطة؛ جرّب متصفحاً حديثاً أو اختر مقطعاً أقصر. | — | common | ثابت | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 1061 | تعذر تجهيز تحويل الفيديو: الترميز غير مدعوم في هذا المتصفح. | — | common | ثابت | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 1071 | تعذر إنتاج ملف الفيديو المضغوط. | — | common | ثابت | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 1084 | تعذر الحفاظ على المسار الصوتي في الفيديو المضغوط — لن يُرفع فيديو صامت. | — | common | ثابت | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 1275 | متصفحك لا يدعم استخراج الصوت محلياً. | — | common | ثابت | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 1303 | تعذر تجهيز استخراج الصوت: الترميز غير مدعوم في هذا المتصفح. | — | common | ثابت | الملف غير محوَّل |  |
| utils/mediaCompressor.ts | 1313 | تعذر إنتاج ملف الصوت. | — | common | ثابت | الملف غير محوَّل |  |

</details>

## 7. اختبار الحروف الكردية والخطوط

- الحروف المختبرة: ڤ گ چ پ ژ ڵ ڕ ێ ۆ ە.
- اختبار الوحدة يتحقق من وجودها داخل `ckb.json` ومن إدراجها في نص مع
  interpolation وأرقام، ولا يغيّر الخط العربي ولا أحجام النصوص.
- في `src/index.css` بديل خطوط للكردية وحدها عبر
  `html[lang="ckb"] body *` (Noto Sans Arabic / IBM Plex Sans Arabic /
  Vazirmatn ثم sans-serif)، فلا يمسّ العربية ولا الإنجليزية.
- اختبار المتصفح `tests/browser/i18n-ckb.spec.ts` يعمل على التطبيق الحقيقي
  ويتحقق بصرياً من اتصال الحروف وظهورها في واجهة فعلية.
