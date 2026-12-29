# جرد نصوص الترجمة ar / ckb / en

> هذا الملف **مولَّد آلياً** بالتشغيل:
> `node artifacts/aani-social/scripts/i18n/inventory.mjs`.
> لا تُحرَّر جداوله يدوياً — عدّل الكود ثم أعد التشغيل.

## 1. المنهجية

- التحليل يجري على شجرة AST من TypeScript (`typescript.createSourceFile`) وليس regex فقط.
- يُفحص: JSXText، وسمات `aria-label` و`title` و`placeholder` و`alt` و`label`،
  واستدعاءات `toast.*` و`alert` و`confirm` و`prompt`، وكل literal أو template عربي،
  والنصوص الإنجليزية الظاهرة في JSX والسمات دون المرور بـ i18n.
- التعليقات ومستوردات المسارات و`className` وأكواد CSS لا تُعدّ نصوص واجهة.
- يُعدّ النص مغطّى فقط إذا كان موضع عرضه مربوطاً بـ `t()`/`translateIn()`، لا بمجرد وجود مفتاح في JSON.
- الفحص لا يكتشف تلقائياً النصوص المولّدة من الخادم أو المخزّنة في قاعدة البيانات (تُعالج في كود العرض، مثل server message mapping).
- الاتجاه: ar وckb من اليمين إلى اليسار (rtl)، وen من اليسار إلى اليمين (ltr).

## 2. أرقام الجرد الحالية

- ملفات المصدر المفحوصة (AST): 546
- الملفات التي تستورد i18n: 25
- مفاتيح i18n مستخدمة فعلياً في الكود: 508 (موضع استدعاء: 574)
- إجمالي المفاتيح في ar.json: 685 / ckb.json: 685 / en.json: 685
- مفاتيح غير مستخدمة في الكود: 177
- مفاتيح ناقصة: ar=0 ckb=0 en=0
- قيم فارغة: 0
- نصوص واجهة ثابتة غير محوَّلة إلى i18n: 5001 (عربية: 4994، إنجليزية: 2، أخرى بلا حروف عربية/لاتينية: 5)

### أسباب الاستثناء (نصوص لا تظهر للمستخدم أو تقنية)

| السبب | العدد |
|---|---|
| سجل تقني (console) | 346 |
| رسالة خطأ داخلية | 155 |
| رمز مفرد | 58 |
| معرّف تقني | 27 |
| كود CSS | 4 |
| معرّف/رابط | 2 |

## 3. الملفات المحوَّلة إلى i18n

| الملف | مفاتيح مستخدمة | نصوص واجهة مترجمة | نصوص واجهة متبقية |
|---|---|---|---|
| [App.tsx](../src/App.tsx) | 6 | نعم | 0 |
| [components/auth/ProfileFormFields.tsx](../src/components/auth/ProfileFormFields.tsx) | 18 | نعم | 0 |
| [components/CommentItem.tsx](../src/components/CommentItem.tsx) | 54 | نعم | 0 |
| [components/CommentsDrawer.tsx](../src/components/CommentsDrawer.tsx) | 57 | نعم | 0 |
| [components/error-boundary.tsx](../src/components/error-boundary.tsx) | 5 | نعم | 0 |
| [components/FeedPostCard.tsx](../src/components/FeedPostCard.tsx) | 40 | نعم | 0 |
| [components/NotificationsModal.tsx](../src/components/NotificationsModal.tsx) | 43 | نعم | 2 |
| [components/PopularityGiftsSheet.tsx](../src/components/PopularityGiftsSheet.tsx) | 47 | نعم | 0 |
| [components/ProfileSettingsPreferences.tsx](../src/components/ProfileSettingsPreferences.tsx) | 46 | نعم | 0 |
| [components/ReelSlide.tsx](../src/components/ReelSlide.tsx) | 44 | نعم | 0 |
| [components/SettingsModal.tsx](../src/components/SettingsModal.tsx) | 43 | نعم | 0 |
| [components/shell/ShellBottomNav.tsx](../src/components/shell/ShellBottomNav.tsx) | 5 | نعم | 0 |
| [components/StoriesBar.tsx](../src/components/StoriesBar.tsx) | 19 | نعم | 0 |
| [components/ui/carousel.tsx](../src/components/ui/carousel.tsx) | 2 | نعم | 0 |
| [components/ui/pagination.tsx](../src/components/ui/pagination.tsx) | 6 | نعم | 0 |
| [components/ui/sidebar.tsx](../src/components/ui/sidebar.tsx) | 5 | نعم | 0 |
| [i18n/index.ts](../src/i18n/index.ts) | 0 | — | 0 |
| [main.tsx](../src/main.tsx) | 0 | — | 0 |
| [pages/AuthPage.tsx](../src/pages/AuthPage.tsx) | 61 | نعم | 2 |
| [pages/FeedPage.tsx](../src/pages/FeedPage.tsx) | 2 | نعم | 0 |
| [pages/not-found.tsx](../src/pages/not-found.tsx) | 4 | نعم | 0 |
| [pages/OnboardingPage.tsx](../src/pages/OnboardingPage.tsx) | 10 | نعم | 0 |
| [pages/ProfilePage.tsx](../src/pages/ProfilePage.tsx) | 42 | نعم | 319 |
| [pages/ReelsPage.tsx](../src/pages/ReelsPage.tsx) | 3 | نعم | 0 |
| [pages/SearchPage.tsx](../src/pages/SearchPage.tsx) | 12 | نعم | 0 |

## 4. الملفات التي ما زالت تحتوي نصوص واجهة غير مترجمة (مرتّبة بالعدد)

| الملف | القسم | عدد النصوص | محوَّل؟ |
|---|---|---|---|
| [pages/MessagesPage.tsx](../src/pages/MessagesPage.tsx) | messages | 359 | لا |
| [pages/ProfilePage.tsx](../src/pages/ProfilePage.tsx) | profile | 319 | نعم (جزئياً) |
| [components/ProfileHighlightsManager.tsx](../src/components/ProfileHighlightsManager.tsx) | profile | 137 | لا |
| [pages/AdminSandbox.tsx](../src/pages/AdminSandbox.tsx) | admin | 127 | لا |
| [features/admin-panel/components/console/AccountsSection.tsx](../src/features/admin-panel/components/console/AccountsSection.tsx) | admin | 118 | لا |
| [features/admin-panel/console/format.ts](../src/features/admin-panel/console/format.ts) | admin | 118 | لا |
| [modules/notification-diagnostics/diagnostics.causes.ts](../src/modules/notification-diagnostics/diagnostics.causes.ts) | notifications | 97 | لا |
| [modules/notification-diagnostics/diagnostics.collector.ts](../src/modules/notification-diagnostics/diagnostics.collector.ts) | notifications | 93 | لا |
| [features/admin-panel/components/console/ReportsSection.tsx](../src/features/admin-panel/components/console/ReportsSection.tsx) | admin | 82 | لا |
| [components/ChatStickerPanel.tsx](../src/components/ChatStickerPanel.tsx) | messages | 74 | لا |
| [components/CallManager.tsx](../src/components/CallManager.tsx) | calls | 73 | لا |
| [modules/notification-diagnostics/diagnostics.push.ts](../src/modules/notification-diagnostics/diagnostics.push.ts) | notifications | 72 | لا |
| [lib/mediaDiagnostics.ts](../src/lib/mediaDiagnostics.ts) | common | 68 | لا |
| [components/CreatePostModal.tsx](../src/components/CreatePostModal.tsx) | common | 60 | لا |
| [components/VideoPreviewModal.tsx](../src/components/VideoPreviewModal.tsx) | common | 59 | لا |
| [lib/appErrors.ts](../src/lib/appErrors.ts) | common | 59 | لا |
| [components/shell/Shell.tsx](../src/components/shell/Shell.tsx) | common | 58 | لا |
| [features/admin-panel/components/console/MessagesReviewSection.tsx](../src/features/admin-panel/components/console/MessagesReviewSection.tsx) | admin | 58 | لا |
| [features/admin-panel/components/console/ContentSection.tsx](../src/features/admin-panel/components/console/ContentSection.tsx) | admin | 55 | لا |
| [lib/storyFonts.ts](../src/lib/storyFonts.ts) | common | 55 | لا |
| [components/account/AccountSettingsPanel.tsx](../src/components/account/AccountSettingsPanel.tsx) | common | 52 | لا |
| [modules/notification-diagnostics/NotificationDiagnostics.tsx](../src/modules/notification-diagnostics/NotificationDiagnostics.tsx) | notifications | 51 | لا |
| [components/ImagePreviewModal.jsx](../src/components/ImagePreviewModal.jsx) | common | 49 | لا |
| [modules/notification-diagnostics/diagnostics.config.ts](../src/modules/notification-diagnostics/diagnostics.config.ts) | notifications | 48 | لا |
| [features/admin-panel/components/console/RolesSection.tsx](../src/features/admin-panel/components/console/RolesSection.tsx) | admin | 47 | لا |
| [features/admin-panel/components/console/UsernamesSection.tsx](../src/features/admin-panel/components/console/UsernamesSection.tsx) | admin | 47 | لا |
| [components/ChatMediaPicker.tsx](../src/components/ChatMediaPicker.tsx) | messages | 45 | لا |
| [components/ChatVideoRecorder.tsx](../src/components/ChatVideoRecorder.tsx) | messages | 44 | لا |
| [lib/storyFilters.ts](../src/lib/storyFilters.ts) | common | 44 | لا |
| [features/admin-panel/permissions/catalog.ts](../src/features/admin-panel/permissions/catalog.ts) | admin | 42 | لا |
| [features/qi-payments/components/QiPurchasesScreen.tsx](../src/features/qi-payments/components/QiPurchasesScreen.tsx) | payments | 41 | لا |
| [features/admin-panel/components/console/SoundLibrarySection.tsx](../src/features/admin-panel/components/console/SoundLibrarySection.tsx) | admin | 40 | لا |
| [features/admin-panel/services/console.ts](../src/features/admin-panel/services/console.ts) | admin | 40 | لا |
| [features/admin-panel/components/console/DiagnosticsSection.tsx](../src/features/admin-panel/components/console/DiagnosticsSection.tsx) | admin | 39 | لا |
| [components/story/StoryErrorDiagnosticPanel.tsx](../src/components/story/StoryErrorDiagnosticPanel.tsx) | stories | 38 | لا |
| [features/admin-panel/components/console/AppealsSection.tsx](../src/features/admin-panel/components/console/AppealsSection.tsx) | admin | 38 | لا |
| [lib/publishDiagnostics.ts](../src/lib/publishDiagnostics.ts) | common | 38 | لا |
| [modules/notification-diagnostics/diagnostics.supabase.ts](../src/modules/notification-diagnostics/diagnostics.supabase.ts) | notifications | 38 | لا |
| [components/NearbyUsersSheet.tsx](../src/components/NearbyUsersSheet.tsx) | common | 36 | لا |
| [features/admin-panel/components/console/ProblemReportsSection.tsx](../src/features/admin-panel/components/console/ProblemReportsSection.tsx) | admin | 36 | لا |
| [lib/pushNotifications.ts](../src/lib/pushNotifications.ts) | common | 34 | لا |
| [components/stories/useStoryViewerActions.ts](../src/components/stories/useStoryViewerActions.ts) | common | 33 | لا |
| [components/story/StoryViewersPanel.tsx](../src/components/story/StoryViewersPanel.tsx) | stories | 33 | لا |
| [features/core-accounts/components/FounderPanel.tsx](../src/features/core-accounts/components/FounderPanel.tsx) | common | 33 | لا |
| [lib/ads/adFailureDiagnostics.ts](../src/lib/ads/adFailureDiagnostics.ts) | ads | 31 | لا |
| [components/SoundPickerSheet.tsx](../src/components/SoundPickerSheet.tsx) | common | 29 | لا |
| [components/StoryEditorTools.tsx](../src/components/StoryEditorTools.tsx) | stories | 27 | لا |
| [features/core-accounts/components/OfficialComposer.tsx](../src/features/core-accounts/components/OfficialComposer.tsx) | common | 27 | لا |
| [features/admin-panel/components/console/ConsoleShell.tsx](../src/features/admin-panel/components/console/ConsoleShell.tsx) | admin | 26 | لا |
| [features/core-accounts/components/AdminDashboard.tsx](../src/features/core-accounts/components/AdminDashboard.tsx) | common | 26 | لا |
| [components/GlobalErrorDiagnostics.tsx](../src/components/GlobalErrorDiagnostics.tsx) | errors | 25 | لا |
| [components/MessagesDiagnosticUI.tsx](../src/components/MessagesDiagnosticUI.tsx) | common | 25 | لا |
| [components/ProfileStoryArchiveView.tsx](../src/components/ProfileStoryArchiveView.tsx) | profile | 25 | لا |
| [features/qi-payments/model.ts](../src/features/qi-payments/model.ts) | payments | 25 | لا |
| [components/StickerStudio.tsx](../src/components/StickerStudio.tsx) | common | 24 | لا |
| [features/core-accounts/roles/definitions.ts](../src/features/core-accounts/roles/definitions.ts) | common | 24 | لا |
| [lib/ads/diagnostics.ts](../src/lib/ads/diagnostics.ts) | ads | 24 | لا |
| [features/admin-panel/components/console/AuditSection.tsx](../src/features/admin-panel/components/console/AuditSection.tsx) | admin | 23 | لا |
| [features/admin-panel/services/rpc.ts](../src/features/admin-panel/services/rpc.ts) | admin | 23 | لا |
| [lib/chatVideo.ts](../src/lib/chatVideo.ts) | common | 23 | لا |
| [lib/nearbyLocation.ts](../src/lib/nearbyLocation.ts) | common | 23 | لا |
| [modules/notification-diagnostics/diagnostics.permissions.ts](../src/modules/notification-diagnostics/diagnostics.permissions.ts) | notifications | 23 | لا |
| [components/MessageAttachmentSheet.tsx](../src/components/MessageAttachmentSheet.tsx) | common | 22 | لا |
| [components/SharedPostPreview.tsx](../src/components/SharedPostPreview.tsx) | common | 22 | لا |
| [lib/globalErrorStore.ts](../src/lib/globalErrorStore.ts) | common | 22 | لا |
| [lib/notificationCopy.ts](../src/lib/notificationCopy.ts) | notifications | 22 | لا |
| [modules/notification-diagnostics/diagnostics.report.ts](../src/modules/notification-diagnostics/diagnostics.report.ts) | notifications | 22 | لا |
| [features/admin-panel/components/console/AdsSection.tsx](../src/features/admin-panel/components/console/AdsSection.tsx) | admin | 21 | لا |
| [components/story/TextOnlyStoryCanvas.tsx](../src/components/story/TextOnlyStoryCanvas.tsx) | stories | 20 | لا |
| [features/admin-panel/components/console/FounderNumbersSection.tsx](../src/features/admin-panel/components/console/FounderNumbersSection.tsx) | admin | 20 | لا |
| [features/admin-panel/services/appealPolicy.ts](../src/features/admin-panel/services/appealPolicy.ts) | admin | 20 | لا |
| [components/FollowRequestsSection.tsx](../src/components/FollowRequestsSection.tsx) | common | 18 | لا |
| [components/PublishErrorPanel.tsx](../src/components/PublishErrorPanel.tsx) | common | 18 | لا |
| [components/MediaPickerModal.jsx](../src/components/MediaPickerModal.jsx) | common | 17 | لا |
| [components/StoryCropOverlay.tsx](../src/components/StoryCropOverlay.tsx) | stories | 17 | لا |
| [modules/admin-broadcast/AdminBroadcastSection.tsx](../src/modules/admin-broadcast/AdminBroadcastSection.tsx) | common | 17 | لا |
| [modules/notification-diagnostics/diagnostics.engine.ts](../src/modules/notification-diagnostics/diagnostics.engine.ts) | notifications | 17 | لا |
| [modules/notification-diagnostics/diagnostics.service-worker.ts](../src/modules/notification-diagnostics/diagnostics.service-worker.ts) | notifications | 17 | لا |
| [components/SavedPostsView.tsx](../src/components/SavedPostsView.tsx) | common | 16 | لا |
| [components/stories/useStoryCreationActions.ts](../src/components/stories/useStoryCreationActions.ts) | common | 16 | لا |
| [lib/interactions/mutations.ts](../src/lib/interactions/mutations.ts) | common | 16 | لا |
| [components/PostPrivacySheet.tsx](../src/components/PostPrivacySheet.tsx) | common | 15 | لا |
| [components/share/ShareSheet.tsx](../src/components/share/ShareSheet.tsx) | common | 15 | لا |
| [features/admin-panel/components/console/ui.tsx](../src/features/admin-panel/components/console/ui.tsx) | admin | 15 | لا |
| [features/admin-panel/components/suspension/SuspensionAppealForm.tsx](../src/features/admin-panel/components/suspension/SuspensionAppealForm.tsx) | admin | 15 | لا |
| [features/profile-visitors/ProfileVisitorsScreen.tsx](../src/features/profile-visitors/ProfileVisitorsScreen.tsx) | profile | 15 | لا |
| [lib/storyUpload.ts](../src/lib/storyUpload.ts) | common | 15 | لا |
| [components/PasswordRecoverySheet.tsx](../src/components/PasswordRecoverySheet.tsx) | auth | 14 | لا |
| [components/PostOptionsSheet.tsx](../src/components/PostOptionsSheet.tsx) | common | 14 | لا |
| [features/admin-panel/console/sections.ts](../src/features/admin-panel/console/sections.ts) | admin | 14 | لا |
| [features/core-accounts/treasury-inventory/components/FinancialInventoryPage.tsx](../src/features/core-accounts/treasury-inventory/components/FinancialInventoryPage.tsx) | common | 14 | لا |
| [lib/fontPreferences.ts](../src/lib/fontPreferences.ts) | common | 14 | لا |
| [components/FollowButton.tsx](../src/components/FollowButton.tsx) | common | 13 | لا |
| [components/comments/CommentComposer.tsx](../src/components/comments/CommentComposer.tsx) | comments | 13 | لا |
| [components/stories/useStoriesData.ts](../src/components/stories/useStoriesData.ts) | common | 13 | لا |
| [lib/postControls.ts](../src/lib/postControls.ts) | common | 13 | لا |
| [features/admin-panel/components/suspension/SuspensionStatusPage.tsx](../src/features/admin-panel/components/suspension/SuspensionStatusPage.tsx) | admin | 12 | لا |
| [hooks/usePosts.ts](../src/hooks/usePosts.ts) | common | 12 | لا |
| [lib/nearbyLocationPolicy.ts](../src/lib/nearbyLocationPolicy.ts) | common | 12 | لا |
| [components/ChatImageMessage.tsx](../src/components/ChatImageMessage.tsx) | messages | 11 | لا |
| [components/CloseFriendsSheet.tsx](../src/components/CloseFriendsSheet.tsx) | common | 11 | لا |
| [components/EditPostSheet.tsx](../src/components/EditPostSheet.tsx) | common | 11 | لا |
| [components/StoryComposerSheet.tsx](../src/components/StoryComposerSheet.tsx) | stories | 11 | لا |
| [components/share/ShareMethodActions.tsx](../src/components/share/ShareMethodActions.tsx) | common | 11 | لا |
| [components/story/StoryHeader.tsx](../src/components/story/StoryHeader.tsx) | stories | 11 | لا |
| [lib/adRewardRules.ts](../src/lib/adRewardRules.ts) | common | 11 | لا |
| [lib/oauthNativeCore.ts](../src/lib/oauthNativeCore.ts) | common | 11 | لا |
| [modules/notification-diagnostics/diagnostics.adapters.ts](../src/modules/notification-diagnostics/diagnostics.adapters.ts) | notifications | 11 | لا |
| [components/ChatVideoMessage.tsx](../src/components/ChatVideoMessage.tsx) | messages | 10 | لا |
| [components/LikesListSheet.tsx](../src/components/LikesListSheet.tsx) | common | 10 | لا |
| [components/StoryCreationEditor.tsx](../src/components/StoryCreationEditor.tsx) | stories | 10 | لا |
| [components/StoryImageSticker.tsx](../src/components/StoryImageSticker.tsx) | stories | 10 | لا |
| [components/StoryTextToolbar.tsx](../src/components/StoryTextToolbar.tsx) | stories | 10 | لا |
| [lib/accountAuth.ts](../src/lib/accountAuth.ts) | common | 10 | لا |
| [lib/oauthRedirect.ts](../src/lib/oauthRedirect.ts) | common | 10 | لا |
| [lib/profileCompletion.ts](../src/lib/profileCompletion.ts) | common | 10 | لا |
| [lib/profileFields.ts](../src/lib/profileFields.ts) | common | 10 | لا |
| [lib/usernameRules.ts](../src/lib/usernameRules.ts) | common | 10 | لا |
| [components/ChatPhotoEditor.tsx](../src/components/ChatPhotoEditor.tsx) | messages | 9 | لا |
| [components/ProfileRoseBadge.tsx](../src/components/ProfileRoseBadge.tsx) | profile | 9 | لا |
| [components/PushNotificationsControl.tsx](../src/components/PushNotificationsControl.tsx) | common | 9 | لا |
| [components/Skeletons.tsx](../src/components/Skeletons.tsx) | common | 9 | لا |
| [components/SoundDetailSheet.tsx](../src/components/SoundDetailSheet.tsx) | common | 9 | لا |
| [components/StoryDmCard.tsx](../src/components/StoryDmCard.tsx) | stories | 9 | لا |
| [components/StoryFilterBar.tsx](../src/components/StoryFilterBar.tsx) | stories | 9 | لا |
| [components/TwemojiText.tsx](../src/components/TwemojiText.tsx) | common | 9 | لا |
| [components/profile/ProfileContentPreview.tsx](../src/components/profile/ProfileContentPreview.tsx) | common | 9 | لا |
| [components/story/StoryReplyControls.tsx](../src/components/story/StoryReplyControls.tsx) | stories | 9 | لا |
| [features/core-accounts/admin/service.ts](../src/features/core-accounts/admin/service.ts) | common | 9 | لا |
| [features/core-accounts/treasury-inventory/access.ts](../src/features/core-accounts/treasury-inventory/access.ts) | common | 9 | لا |
| [features/core-accounts/types/account.ts](../src/features/core-accounts/types/account.ts) | common | 9 | لا |
| [pages/legal.tsx](../src/pages/legal.tsx) | common | 9 | لا |
| [components/HighlightCoverCropper.tsx](../src/components/HighlightCoverCropper.tsx) | common | 8 | لا |
| [components/PublishOptionsSheet.tsx](../src/components/PublishOptionsSheet.tsx) | common | 8 | لا |
| [components/StoryMentionPicker.tsx](../src/components/StoryMentionPicker.tsx) | stories | 8 | لا |
| [components/gifts/GiftVisual.tsx](../src/components/gifts/GiftVisual.tsx) | gifts | 8 | لا |
| [components/stories/StoryReplyCard.tsx](../src/components/stories/StoryReplyCard.tsx) | common | 8 | لا |
| [features/admin-panel/console/menu.ts](../src/features/admin-panel/console/menu.ts) | admin | 8 | لا |
| [features/admin-panel/services/appealAttachments.ts](../src/features/admin-panel/services/appealAttachments.ts) | admin | 8 | لا |
| [lib/accountLifecycle.ts](../src/lib/accountLifecycle.ts) | common | 8 | لا |
| [lib/nearbyLocationFlow.ts](../src/lib/nearbyLocationFlow.ts) | common | 8 | لا |
| [lib/types.ts](../src/lib/types.ts) | common | 8 | لا |
| [components/CustomAllowedCommentersModal.tsx](../src/components/CustomAllowedCommentersModal.tsx) | common | 7 | لا |
| [components/MediaDiagnosticAlert.tsx](../src/components/MediaDiagnosticAlert.tsx) | common | 7 | لا |
| [components/PostImagePreview.tsx](../src/components/PostImagePreview.tsx) | common | 7 | لا |
| [features/admin-panel/console/reportTarget.ts](../src/features/admin-panel/console/reportTarget.ts) | admin | 7 | لا |
| [features/core-accounts/official/service.ts](../src/features/core-accounts/official/service.ts) | common | 7 | لا |
| [features/qi-payments/service.ts](../src/features/qi-payments/service.ts) | payments | 7 | لا |
| [lib/accountEmailChange.ts](../src/lib/accountEmailChange.ts) | common | 7 | لا |
| [lib/accountMfa.ts](../src/lib/accountMfa.ts) | common | 7 | لا |
| [lib/accountSessions.ts](../src/lib/accountSessions.ts) | common | 7 | لا |
| [lib/adRewardUi.ts](../src/lib/adRewardUi.ts) | common | 7 | لا |
| [lib/gifts.ts](../src/lib/gifts.ts) | gifts | 7 | لا |
| [lib/interactions/commentWrites.ts](../src/lib/interactions/commentWrites.ts) | common | 7 | لا |
| [lib/roseBadge.ts](../src/lib/roseBadge.ts) | common | 7 | لا |
| [modules/notification-diagnostics/edge/notification-diagnostics-test.ts](../src/modules/notification-diagnostics/edge/notification-diagnostics-test.ts) | notifications | 7 | لا |
| [pages/MfaChallengePage.tsx](../src/pages/MfaChallengePage.tsx) | common | 7 | لا |
| [components/PostCard.tsx](../src/components/PostCard.tsx) | common | 6 | لا |
| [components/stories/StoriesStrip.tsx](../src/components/stories/StoriesStrip.tsx) | common | 6 | لا |
| [features/admin-panel/components/console/AppealImageViewer.tsx](../src/features/admin-panel/components/console/AppealImageViewer.tsx) | admin | 6 | لا |
| [features/admin-panel/components/suspension/SuspensionPendingPage.tsx](../src/features/admin-panel/components/suspension/SuspensionPendingPage.tsx) | admin | 6 | لا |
| [features/admin-panel/components/suspension/SuspensionResultPage.tsx](../src/features/admin-panel/components/suspension/SuspensionResultPage.tsx) | admin | 6 | لا |
| [features/core-accounts/treasury-inventory/services/privateReport.ts](../src/features/core-accounts/treasury-inventory/services/privateReport.ts) | common | 6 | لا |
| [lib/apiBase.ts](../src/lib/apiBase.ts) | common | 6 | لا |
| [components/PostHeaderIdentity.tsx](../src/components/PostHeaderIdentity.tsx) | common | 5 | لا |
| [components/PostVideoPreview.tsx](../src/components/PostVideoPreview.tsx) | common | 5 | لا |
| [components/messages/ConversationComposerGate.tsx](../src/components/messages/ConversationComposerGate.tsx) | messages | 5 | لا |
| [components/share/ShareSheetHeader.tsx](../src/components/share/ShareSheetHeader.tsx) | common | 5 | لا |
| [components/shell/UnifiedTopBar.tsx](../src/components/shell/UnifiedTopBar.tsx) | common | 5 | لا |
| [features/profile-cinematic-entry/service.ts](../src/features/profile-cinematic-entry/service.ts) | profile | 5 | لا |
| [features/profile-visitors/service.ts](../src/features/profile-visitors/service.ts) | profile | 5 | لا |
| [lib/accountPhoneAlias.ts](../src/lib/accountPhoneAlias.ts) | common | 5 | لا |
| [lib/ads/nativeFeed.ts](../src/lib/ads/nativeFeed.ts) | ads | 5 | لا |
| [lib/appShared.ts](../src/lib/appShared.ts) | common | 5 | لا |
| [lib/deviceTokens.ts](../src/lib/deviceTokens.ts) | common | 5 | لا |
| [lib/pushSignOut.ts](../src/lib/pushSignOut.ts) | common | 5 | لا |
| [modules/admin-broadcast/adminBroadcast.ts](../src/modules/admin-broadcast/adminBroadcast.ts) | common | 5 | لا |
| [modules/notification-diagnostics/diagnostics.firebase.ts](../src/modules/notification-diagnostics/diagnostics.firebase.ts) | notifications | 5 | لا |
| [components/FollowListView.tsx](../src/components/FollowListView.tsx) | common | 4 | لا |
| [components/PostAudioBadge.tsx](../src/components/PostAudioBadge.tsx) | common | 4 | لا |
| [components/PostMetadataChips.tsx](../src/components/PostMetadataChips.tsx) | common | 4 | لا |
| [components/SignedMedia.tsx](../src/components/SignedMedia.tsx) | common | 4 | لا |
| [components/UserSuggestionCard.tsx](../src/components/UserSuggestionCard.tsx) | search | 4 | لا |
| [components/shell/ShellTopBar.tsx](../src/components/shell/ShellTopBar.tsx) | common | 4 | لا |
| [components/stories/storiesData.ts](../src/components/stories/storiesData.ts) | common | 4 | لا |
| [features/core-accounts/founder/service.ts](../src/features/core-accounts/founder/service.ts) | common | 4 | لا |
| [lib/authGate.ts](../src/lib/authGate.ts) | common | 4 | لا |
| [lib/interactions/comments.ts](../src/lib/interactions/comments.ts) | common | 4 | لا |
| [lib/mediaAccess.ts](../src/lib/mediaAccess.ts) | common | 4 | لا |
| [lib/messagesReportTarget.ts](../src/lib/messagesReportTarget.ts) | messages | 4 | لا |
| [lib/onboardingPassword.ts](../src/lib/onboardingPassword.ts) | common | 4 | لا |
| [lib/reportSubmit.ts](../src/lib/reportSubmit.ts) | common | 4 | لا |
| [modules/notification-diagnostics/NotificationDiagnosticsPage.tsx](../src/modules/notification-diagnostics/NotificationDiagnosticsPage.tsx) | notifications | 4 | لا |
| [utils/mediaCompressor.ts](../src/utils/mediaCompressor.ts) | common | 4 | لا |
| [components/GlobalErrorToast.tsx](../src/components/GlobalErrorToast.tsx) | errors | 3 | لا |
| [components/ProfileFeedViewer.tsx](../src/components/ProfileFeedViewer.tsx) | profile | 3 | لا |
| [components/ads/NativeAdFrame.tsx](../src/components/ads/NativeAdFrame.tsx) | ads | 3 | لا |
| [components/ads/PopularityAdBanner.tsx](../src/components/ads/PopularityAdBanner.tsx) | ads | 3 | لا |
| [components/ads/ReelAdSlide.tsx](../src/components/ads/ReelAdSlide.tsx) | ads | 3 | لا |
| [components/ads/StoryAdOverlay.tsx](../src/components/ads/StoryAdOverlay.tsx) | ads | 3 | لا |
| [components/comments/CommentMediaPicker.tsx](../src/components/comments/CommentMediaPicker.tsx) | comments | 3 | لا |
| [components/share/ShareComposerFooter.tsx](../src/components/share/ShareComposerFooter.tsx) | common | 3 | لا |
| [features/admin-panel/components/AdminPanel.tsx](../src/features/admin-panel/components/AdminPanel.tsx) | admin | 3 | لا |
| [features/admin-panel/console/appealAttachmentDisplay.ts](../src/features/admin-panel/console/appealAttachmentDisplay.ts) | admin | 3 | لا |
| [features/core-accounts/components/CoreAccountNav.tsx](../src/features/core-accounts/components/CoreAccountNav.tsx) | common | 3 | لا |
| [features/core-accounts/services/rbac.ts](../src/features/core-accounts/services/rbac.ts) | common | 3 | لا |
| [lib/uploadLedgerQueue.ts](../src/lib/uploadLedgerQueue.ts) | common | 3 | لا |
| [lib/userSuggestionsCore.ts](../src/lib/userSuggestionsCore.ts) | common | 3 | لا |
| [lib/walletBalanceStore.ts](../src/lib/walletBalanceStore.ts) | common | 3 | لا |
| [components/EmptyState.tsx](../src/components/EmptyState.tsx) | common | 2 | لا |
| [components/ExpandablePostText.tsx](../src/components/ExpandablePostText.tsx) | common | 2 | لا |
| [components/NotificationsModal.tsx](../src/components/NotificationsModal.tsx) | notifications | 2 | نعم (جزئياً) |
| [components/ProfileReelsPlayer.tsx](../src/components/ProfileReelsPlayer.tsx) | profile | 2 | لا |
| [components/ads/AdFrame.tsx](../src/components/ads/AdFrame.tsx) | ads | 2 | لا |
| [components/comments/CommentMediaPreview.tsx](../src/components/comments/CommentMediaPreview.tsx) | comments | 2 | لا |
| [components/share/ShareRecipientList.tsx](../src/components/share/ShareRecipientList.tsx) | common | 2 | لا |
| [components/story/StoryCreatorModesBar.tsx](../src/components/story/StoryCreatorModesBar.tsx) | stories | 2 | لا |
| [features/admin-panel/components/SuspensionScreen.tsx](../src/features/admin-panel/components/SuspensionScreen.tsx) | admin | 2 | لا |
| [features/core-accounts/admin/guard.ts](../src/features/core-accounts/admin/guard.ts) | common | 2 | لا |
| [features/core-accounts/components/RoleGate.tsx](../src/features/core-accounts/components/RoleGate.tsx) | common | 2 | لا |
| [features/core-accounts/founder/guard.ts](../src/features/core-accounts/founder/guard.ts) | common | 2 | لا |
| [features/core-accounts/official/guard.ts](../src/features/core-accounts/official/guard.ts) | common | 2 | لا |
| [i18n/config.ts](../src/i18n/config.ts) | common | 2 | لا |
| [lib/chatVideoCompression.ts](../src/lib/chatVideoCompression.ts) | common | 2 | لا |
| [lib/chatVideoSend.ts](../src/lib/chatVideoSend.ts) | common | 2 | لا |
| [lib/mediaFailure.ts](../src/lib/mediaFailure.ts) | common | 2 | لا |
| [lib/messagesVoiceServer.ts](../src/lib/messagesVoiceServer.ts) | messages | 2 | لا |
| [lib/phoneLoginSession.ts](../src/lib/phoneLoginSession.ts) | common | 2 | لا |
| [lib/pushForeground.ts](../src/lib/pushForeground.ts) | common | 2 | لا |
| [lib/sounds.ts](../src/lib/sounds.ts) | common | 2 | لا |
| [modules/notification-diagnostics/diagnostics.security.ts](../src/modules/notification-diagnostics/diagnostics.security.ts) | notifications | 2 | لا |
| [pages/AuthPage.tsx](../src/pages/AuthPage.tsx) | auth | 2 | نعم (جزئياً) |
| [components/AaniBrandLogo.tsx](../src/components/AaniBrandLogo.tsx) | common | 1 | لا |
| [components/AaniWordmark.tsx](../src/components/AaniWordmark.tsx) | common | 1 | لا |
| [components/AdPrivacyOptionsButton.tsx](../src/components/AdPrivacyOptionsButton.tsx) | common | 1 | لا |
| [components/ChatStickerMessage.tsx](../src/components/ChatStickerMessage.tsx) | messages | 1 | لا |
| [components/DefaultAvatar.tsx](../src/components/DefaultAvatar.tsx) | common | 1 | لا |
| [components/EarnFreeAdButton.tsx](../src/components/EarnFreeAdButton.tsx) | common | 1 | لا |
| [components/FeedReelViewer.tsx](../src/components/FeedReelViewer.tsx) | reels | 1 | لا |
| [components/GoldCoin.tsx](../src/components/GoldCoin.tsx) | common | 1 | لا |
| [components/StoryExpirySlider.tsx](../src/components/StoryExpirySlider.tsx) | stories | 1 | لا |
| [components/StoryViewer.tsx](../src/components/StoryViewer.tsx) | stories | 1 | لا |
| [components/VerifiedBadge.tsx](../src/components/VerifiedBadge.tsx) | common | 1 | لا |
| [components/ads/AdFailureNote.tsx](../src/components/ads/AdFailureNote.tsx) | ads | 1 | لا |
| [components/branding/aaniWelcomeTimeline.ts](../src/components/branding/aaniWelcomeTimeline.ts) | common | 1 | لا |
| [components/comments/CommentMentionSuggestions.tsx](../src/components/comments/CommentMentionSuggestions.tsx) | comments | 1 | لا |
| [components/comments/CommentsList.tsx](../src/components/comments/CommentsList.tsx) | comments | 1 | لا |
| [components/gifts/BlueGemGiftAnimation.tsx](../src/components/gifts/BlueGemGiftAnimation.tsx) | gifts | 1 | لا |
| [components/gifts/DoubleHeartsGiftAnimation.tsx](../src/components/gifts/DoubleHeartsGiftAnimation.tsx) | gifts | 1 | لا |
| [components/gifts/GoldenCrownGiftAnimation.tsx](../src/components/gifts/GoldenCrownGiftAnimation.tsx) | gifts | 1 | لا |
| [components/gifts/GoldenLionGiftAnimation.tsx](../src/components/gifts/GoldenLionGiftAnimation.tsx) | gifts | 1 | لا |
| [components/gifts/TripleStarsGiftAnimation.tsx](../src/components/gifts/TripleStarsGiftAnimation.tsx) | gifts | 1 | لا |
| [components/shell/AaniRefreshIndicator.tsx](../src/components/shell/AaniRefreshIndicator.tsx) | common | 1 | لا |
| [features/admin-panel/components/suspension/SuspensionIdentity.tsx](../src/features/admin-panel/components/suspension/SuspensionIdentity.tsx) | admin | 1 | لا |
| [features/admin-panel/hooks/useMySuspension.ts](../src/features/admin-panel/hooks/useMySuspension.ts) | admin | 1 | لا |
| [hooks/useAppSession.ts](../src/hooks/useAppSession.ts) | common | 1 | لا |
| [lib/ads/adDiagnosticSanitize.ts](../src/lib/ads/adDiagnosticSanitize.ts) | ads | 1 | لا |
| [lib/errorRedaction.ts](../src/lib/errorRedaction.ts) | common | 1 | لا |
| [lib/interactions/saved.ts](../src/lib/interactions/saved.ts) | common | 1 | لا |
| [lib/messagesPartnerSuspension.ts](../src/lib/messagesPartnerSuspension.ts) | messages | 1 | لا |
| [lib/mfaGateController.ts](../src/lib/mfaGateController.ts) | common | 1 | لا |
| [lib/mfaGateReader.ts](../src/lib/mfaGateReader.ts) | common | 1 | لا |
| [lib/pushNative.ts](../src/lib/pushNative.ts) | common | 1 | لا |
| [lib/textLayout.ts](../src/lib/textLayout.ts) | common | 1 | لا |
| [lib/userSuggestions.ts](../src/lib/userSuggestions.ts) | common | 1 | لا |
| [modules/admin-broadcast/AdminBroadcastBubble.tsx](../src/modules/admin-broadcast/AdminBroadcastBubble.tsx) | common | 1 | لا |
| [pages/PostDetailPage.tsx](../src/pages/PostDetailPage.tsx) | common | 1 | لا |
| [pages/QiPurchasesPage.tsx](../src/pages/QiPurchasesPage.tsx) | payments | 1 | لا |

## 5. المفاتيح الناقصة أو غير المستخدمة

- ناقصة من ar (0): لا يوجد
- ناقصة من ckb (0): لا يوجد
- ناقصة من en (0): لا يوجد
- قيم فارغة (0): لا يوجد
- غير مستخدمة (177): `admin.accounts`, `admin.audit`, `admin.content`, `admin.panel`, `admin.reports`, `admin.roles`, `ads.loading`, `ads.reward`, `ads.title`, `auth.createAccount`, `auth.email`, `auth.forgotPassword`, `auth.haveAccount`, `auth.login`, `auth.noAccount`, `auth.password`, `auth.signInWithApple`, `auth.signInWithGoogle`, `auth.signup`, `auth.submit`, `auth.submitting`, `auth.username`, `auth.welcomeBack`, `auth.welcomeSubtitle`, `auth.welcomeTitle`, `calls.accept`, `calls.call`, `calls.decline`, `calls.end`, `calls.incoming`, `calls.missed`, `calls.mute`, `calls.speaker`, `comments.empty`, `comments.loading`, `comments.placeholder`, `comments.profileOf`, `comments.send`, `common.appName`, `common.apply`, `common.back`, `common.close`, `common.confirm`, `common.copied`, `common.copy`, `common.default`, `common.done`, `common.error`, `common.kurdishAlphabet`, `common.noResults`, `common.now`, `common.off`, `common.on`, `common.optional`, `common.save`, `common.search`, `common.success`, `common.user`, `errors.generic`, `errors.mfaRequired`, `errors.mfaUnavailable`, `errors.network`, `errors.profileLoadFailed`, `errors.sessionRestoreFailed`, `feed.empty`, `feed.following`, `feed.forYou`, `feed.loading`, `feed.refresh`, `feed.title`, `gifts.send`, `gifts.title`, `legal.back`, `legal.privacyPolicy`, `legal.terms`, `media.camera`, `media.choose`, `media.gallery`, `media.photo`, `media.upload`, `media.uploadFailed`, `media.uploading`, `media.video`, `messages.empty`, `messages.placeholder`, `messages.searchPlaceholder`, `messages.send`, `messages.title`, `navigation.home`, `navigation.notifications`, `navigation.settings`, `notifications.all`, `notifications.empty`, `notifications.followers`, `notifications.interactions`, `notifications.loading`, `notifications.markAllRead`, `notifications.messages`, `notifications.stories`, `notifications.tabs.all`, `notifications.tabs.comments`, `notifications.tabs.follows`, `notifications.tabs.likes`, `notifications.tabs.suggestions`, `onboarding.bio`, `onboarding.completed`, `onboarding.displayName`, `onboarding.signOut`, `onboarding.subtitle`, `onboarding.title`, `payments.history`, `payments.purchase`, `payments.title`, `payments.wallet`, `posts.comment`, `posts.delete`, `posts.edit`, `posts.more`, `posts.save`, `posts.saved`, `posts.share`, `privacy.privateAccountDescription`, `privacy.title`, `profile.editProfile`, `profile.follow`, `profile.followers`, `profile.followersCount`, `profile.following`, `profile.followingCount`, `profile.loading`, `profile.message`, `profile.myProfile`, `profile.posts`, `profile.share`, `profile.verified`, `reels.empty`, `reels.title`, `search.noResults`, `search.placeholder`, `search.posts`, `search.resultsCount_few`, `search.resultsCount_many`, `search.resultsCount_one`, `search.resultsCount_other`, `search.resultsCount_two`, `search.users`, `settings.blockedAccounts`, `settings.followers`, `settings.followersDescription`, `settings.interactions`, `settings.interactionsDescription`, `settings.messages`, `settings.messagesDescription`, `settings.mutedAccounts`, `settings.password`, `settings.permissionDenied`, `settings.permissionGranted`, `settings.permissionPrompt`, `settings.permissionPromptWithRationale`, `settings.securityDevices`, `settings.stories`, `settings.storiesDescription`, `settings.title`, `stories.add`, `stories.title`, `stories.viewers`, `stories.yourStory`, `success.copied`, `success.done`, `success.languageChanged`, `success.saved`, `support.contact`, `support.title`, `validation.invalidEmail`, `validation.invalidUsername`, `validation.minLength`, `validation.required`

## 6. قائمة النصوص غير المحوَّلة (تفصيل كامل)

<details><summary>5001 نصاً — المسار والسطر والنص والقسم والنوع</summary>

| المسار | السطر | النص | القسم | النوع | الحالة |
|---|---|---|---|---|---|
| components/AaniBrandLogo.tsx | 34 | آني - Aani | common | سمة JSX | الملف غير محوَّل |
| components/AaniWordmark.tsx | 47 | آني - Ani | common | literal عربي | الملف غير محوَّل |
| components/AdPrivacyOptionsButton.tsx | 45 | خيارات خصوصية الإعلانات | common | JSX | الملف غير محوَّل |
| components/CallManager.tsx | 801 | انقطع الاتصال. حاول إجراء المكالمة مرة أخرى. | calls | toast/alert | الملف غير محوَّل |
| components/CallManager.tsx | 1098 | تعذر تفعيل الفيديو لدى الطرف الآخر. | calls | toast/alert | الملف غير محوَّل |
| components/CallManager.tsx | 1176 | لم يتم قبول المكالمة. | calls | toast/alert | الملف غير محوَّل |
| components/CallManager.tsx | 1182 | المستخدم مشغول بمكالمة أخرى. | calls | toast/alert | الملف غير محوَّل |
| components/CallManager.tsx | 1186 | تعذر على الطرف الآخر السماح باستخدام الميكروفون أو الكاميرا. | calls | toast/alert | الملف غير محوَّل |
| components/CallManager.tsx | 1211 | تعذر إنشاء الاتصال. حاول مرة أخرى. | calls | toast/alert | الملف غير محوَّل |
| components/CallManager.tsx | 1343 | افتح محادثة مع الشخص الذي تريد الاتصال به أولاً. | calls | toast/alert | الملف غير محوَّل |
| components/CallManager.tsx | 1350 | لديك مكالمة جارية بالفعل. | calls | toast/alert | الملف غير محوَّل |
| components/CallManager.tsx | 1359 | تعذر التحقق من حالة الحظر. حاول مرة أخرى. | calls | toast/alert | الملف غير محوَّل |
| components/CallManager.tsx | 1363 | لا يمكن إجراء مكالمة مع هذا الحساب. | calls | toast/alert | الملف غير محوَّل |
| components/CallManager.tsx | 1460 | تعذر حفظ جلسة المكالمة على الخادم. تحقق من الاتصال ثم حاول مرة أخرى. | calls | toast/alert | الملف غير محوَّل |
| components/CallManager.tsx | 1475 | يرجى السماح بالوصول إلى الميكروفون أو الكاميرا من إعدادات المتصفح لإجراء المكالمة. | calls | toast/alert | الملف غير محوَّل |
| components/CallManager.tsx | 1478 | خدمة المكالمات | calls | literal عربي | الملف غير محوَّل |
| components/CallManager.tsx | 1480 | تعذر بدء المكالمة. تحقق من الأذونات واتصال الإنترنت ثم حاول مرة أخرى. | calls | literal عربي | الملف غير محوَّل |
| components/CallManager.tsx | 1499 | تعذر التحقق من حالة الحظر. حاول مرة أخرى. | calls | toast/alert | الملف غير محوَّل |
| components/CallManager.tsx | 1504 | لا يمكن إجراء مكالمة مع هذا الحساب. | calls | toast/alert | الملف غير محوَّل |
| components/CallManager.tsx | 1566 | انتهت المكالمة أو لم تعد موجودة. | calls | toast/alert | الملف غير محوَّل |
| components/CallManager.tsx | 1569 | لا تملك صلاحية قبول هذه المكالمة. | calls | toast/alert | الملف غير محوَّل |
| components/CallManager.tsx | 1572 | تعذر قبول المكالمة على الخادم. تحقق من الاتصال ثم حاول مرة أخرى. | calls | toast/alert | الملف غير محوَّل |
| components/CallManager.tsx | 1617 | يرجى السماح بالوصول إلى الميكروفون أو الكاميرا من إعدادات المتصفح لقبول المكالمة. | calls | toast/alert | الملف غير محوَّل |
| components/CallManager.tsx | 1620 | تعذر قبول المكالمة. تحقق من الأذونات واتصال الإنترنت ثم حاول مرة أخرى. | calls | toast/alert | الملف غير محوَّل |
| components/CallManager.tsx | 1766 | يرجى السماح بالوصول إلى الكاميرا من إعدادات المتصفح لتشغيل الفيديو. | calls | literal عربي | الملف غير محوَّل |
| components/CallManager.tsx | 1767 | تعذر تشغيل الكاميرا. تحقق من الأذونات واتصال الإنترنت ثم حاول مرة أخرى. | calls | literal عربي | الملف غير محوَّل |
| components/CallManager.tsx | 1819 | يرجى السماح بالوصول إلى الكاميرا لقلب اتجاه الفيديو. | calls | literal عربي | الملف غير محوَّل |
| components/CallManager.tsx | 1820 | تعذر قلب الكاميرا. تحقق من دعم الكاميرا الخلفية ثم حاول مرة أخرى. | calls | literal عربي | الملف غير محوَّل |
| components/CallManager.tsx | 1837 | تعذر تحويل مخرج الصوت. تحقق من إعدادات الصوت ثم حاول مرة أخرى. | calls | toast/alert | الملف غير محوَّل |
| components/CallManager.tsx | 1849 | تعذر تحويل مخرج الصوت. حاول مرة أخرى. | calls | toast/alert | الملف غير محوَّل |
| components/CallManager.tsx | 1928 | افتح محادثة مع الشخص الذي تريد الاتصال به أولاً. | calls | toast/alert | الملف غير محوَّل |
| components/CallManager.tsx | 1932 | لديك مكالمة جارية بالفعل. | calls | toast/alert | الملف غير محوَّل |
| components/CallManager.tsx | 1961 | انتهت المكالمة الواردة أو لم تعد متاحة. | calls | toast/alert | الملف غير محوَّل |
| components/CallManager.tsx | 2307 | إغلاق | calls | سمة JSX | الملف غير محوَّل |
| components/CallManager.tsx | 2308 | بدء مكالمة | calls | JSX | الملف غير محوَّل |
| components/CallManager.tsx | 2312 | اتصال صوتي | calls | JSX | الملف غير محوَّل |
| components/CallManager.tsx | 2316 | اتصال فيديو | calls | JSX | الملف غير محوَّل |
| components/CallManager.tsx | 2331 | مكالمة فيديو | calls | literal عربي | الملف غير محوَّل |
| components/CallManager.tsx | 2331 | مكالمة صوتية | calls | literal عربي | الملف غير محوَّل |
| components/CallManager.tsx | 2373 | تصغير المكالمة | calls | سمة JSX | الملف غير محوَّل |
| components/CallManager.tsx | 2385 | فيديو الطرف الآخر | calls | سمة JSX | الملف غير محوَّل |
| components/CallManager.tsx | 2398 | الفيديو المحلي، اسحب لتحريكه واضغط مرتين لتغيير الحجم | calls | سمة JSX | الملف غير محوَّل |
| components/CallManager.tsx | 2437 | تم إنهاء المكالمة | calls | literal عربي | الملف غير محوَّل |
| components/CallManager.tsx | 2438 | تم رفض المكالمة | calls | literal عربي | الملف غير محوَّل |
| components/CallManager.tsx | 2439 | لا يوجد رد... | calls | literal عربي | الملف غير محوَّل |
| components/CallManager.tsx | 2440 | خط مشغول... | calls | literal عربي | الملف غير محوَّل |
| components/CallManager.tsx | 2442 | يرن... | calls | literal عربي | الملف غير محوَّل |
| components/CallManager.tsx | 2442 | جاري الاتصال... | calls | literal عربي | الملف غير محوَّل |
| components/CallManager.tsx | 2444 | جاري التوصيل | calls | literal عربي | الملف غير محوَّل |
| components/CallManager.tsx | 2445 | مكالمة ${…} واردة | calls | ديناميكي (template) | الملف غير محوَّل |
| components/CallManager.tsx | 2445 | فيديو | calls | literal عربي | الملف غير محوَّل |
| components/CallManager.tsx | 2445 | صوتية | calls | literal عربي | الملف غير محوَّل |
| components/CallManager.tsx | 2445 | } واردة` | calls | literal عربي | الملف غير محوَّل |
| components/CallManager.tsx | 2448 | مدة المكالمة ${…} | calls | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/CallManager.tsx | 2448 | مدة المكالمة | calls | JSX | الملف غير محوَّل |
| components/CallManager.tsx | 2477 | تم إنهاء المكالمة | calls | literal عربي | الملف غير محوَّل |
| components/CallManager.tsx | 2477 | المكالمة متصلة | calls | literal عربي | الملف غير محوَّل |
| components/CallManager.tsx | 2480 | مدة المكالمة ${…} | calls | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/CallManager.tsx | 2480 | مدة المكالمة | calls | JSX | الملف غير محوَّل |
| components/CallManager.tsx | 2481 | مدة المكالمة ${…} | calls | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/CallManager.tsx | 2484 | الفيديو المحلي | calls | سمة JSX | الملف غير محوَّل |
| components/CallManager.tsx | 2492 | الفيديو المحلي | calls | سمة JSX | الملف غير محوَّل |
| components/CallManager.tsx | 2497 | رفض المكالمة | calls | سمة JSX | الملف غير محوَّل |
| components/CallManager.tsx | 2498 | قبول المكالمة | calls | سمة JSX | الملف غير محوَّل |
| components/CallManager.tsx | 2502 | إلغاء كتم الصوت | calls | literal عربي | الملف غير محوَّل |
| components/CallManager.tsx | 2502 | كتم الصوت | calls | literal عربي | الملف غير محوَّل |
| components/CallManager.tsx | 2503 | إلغاء الاتصال | calls | سمة JSX | الملف غير محوَّل |
| components/CallManager.tsx | 2507 | إلغاء كتم الصوت | calls | literal عربي | الملف غير محوَّل |
| components/CallManager.tsx | 2507 | كتم الصوت | calls | literal عربي | الملف غير محوَّل |
| components/CallManager.tsx | 2508 | تشغيل الكاميرا | calls | literal عربي | الملف غير محوَّل |
| components/CallManager.tsx | 2508 | إيقاف الكاميرا | calls | literal عربي | الملف غير محوَّل |
| components/CallManager.tsx | 2509 | التبديل إلى الكاميرا الخلفية | calls | literal عربي | الملف غير محوَّل |
| components/CallManager.tsx | 2509 | التبديل إلى الكاميرا الأمامية | calls | literal عربي | الملف غير محوَّل |
| components/CallManager.tsx | 2510 | إيقاف مكبر الصوت | calls | literal عربي | الملف غير محوَّل |
| components/CallManager.tsx | 2510 | تشغيل مكبر الصوت | calls | literal عربي | الملف غير محوَّل |
| components/CallManager.tsx | 2511 | إنهاء المكالمة | calls | سمة JSX | الملف غير محوَّل |
| components/ChatImageMessage.tsx | 129 | تعذر تجهيز الصورة. تحقق من الاتصال وحاول مرة أخرى. | messages | toast/alert | الملف غير محوَّل |
| components/ChatImageMessage.tsx | 167 | تعذر تحميل الصورة المؤقتة بأمان. حاول مرة أخرى. | messages | toast/alert | الملف غير محوَّل |
| components/ChatImageMessage.tsx | 233 | تم الفتح | messages | JSX | الملف غير محوَّل |
| components/ChatImageMessage.tsx | 237 | عرض الصورة المؤقتة | messages | سمة JSX | الملف غير محوَّل |
| components/ChatImageMessage.tsx | 239 | صورة مؤقتة | messages | JSX | الملف غير محوَّل |
| components/ChatImageMessage.tsx | 246 | عرض الصورة ${…} | messages | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/ChatImageMessage.tsx | 247 | صورة مرسلة ${…} | messages | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/ChatImageMessage.tsx | 259 | عرض الصورة | messages | سمة JSX | الملف غير محوَّل |
| components/ChatImageMessage.tsx | 264 | إغلاق الصورة | messages | سمة JSX | الملف غير محوَّل |
| components/ChatImageMessage.tsx | 266 | جارٍ تحميل الصورة | messages | سمة JSX | الملف غير محوَّل |
| components/ChatImageMessage.tsx | 276 | صورة مؤقتة | messages | سمة JSX | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 84 | جارٍ إرسال الوسائط... | messages | toast/alert | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 122 | اختر صورة بصيغة مدعومة. | messages | literal عربي | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 122 | اختر فيديو بصيغة مدعومة. | messages | literal عربي | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 128 | يمكن تحديد ${…} عناصر كحد أقصى. | messages | toast/alert (ديناميكي) | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 128 | يمكن تحديد ${…} عناصر كحد أقصى. | messages | ديناميكي (template) | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 128 | } عناصر كحد أقصى.` | messages | literal عربي | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 153 | يمكن تحديد ${…} عناصر كحد أقصى. | messages | toast/alert (ديناميكي) | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 153 | يمكن تحديد ${…} عناصر كحد أقصى. | messages | ديناميكي (template) | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 153 | } عناصر كحد أقصى.` | messages | literal عربي | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 182 | تعذر إرسال الوسائط لأن المحادثة أو قاعدة البيانات غير جاهزة. | messages | toast/alert | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 205 | تعذر عرض معاينة الوسائط. حاول اختيارها مرة أخرى. | messages | toast/alert | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 300 | تم إرسال الوسائط | messages | toast/alert | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 309 | تعذر إرسال الوسائط. تحقق من الاتصال وحاول مرة أخرى. | messages | literal عربي | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 317 | تعذر إرسال الفيديو لأن المحادثة غير جاهزة. | messages | toast/alert | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 367 | تم إرسال الفيديو | messages | toast/alert | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 376 | تم إرسال الفيديو | messages | toast/alert | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 383 | تعذر إرسال الفيديو. حاول مرة أخرى. | messages | literal عربي | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 403 | اختيار الوسائط | messages | سمة JSX | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 405 | أدوات اختيار الوسائط | messages | سمة JSX | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 406 | الصور | messages | سمة JSX | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 406 | الصور | messages | سمة JSX | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 409 | الفيديو | messages | سمة JSX | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 409 | الفيديو | messages | سمة JSX | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 412 | الكاميرا | messages | سمة JSX | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 412 | الكاميرا | messages | سمة JSX | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 416 | إغلاق منتقي الوسائط | messages | سمة JSX | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 420 | الصور المحددة من الجهاز | messages | سمة JSX | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 424 | إلغاء تحديد الصورة ${…} | messages | ديناميكي (template) | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 424 | تحديد الصورة ${…} | messages | ديناميكي (template) | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 425 | صورة من الجهاز | messages | literal عربي | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 432 | إضافة صور من الجهاز | messages | literal عربي | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 432 | اختيار صور من الجهاز | messages | literal عربي | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 436 | الفيديوهات المحددة من الجهاز | messages | سمة JSX | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 440 | إلغاء تحديد الفيديو ${…} | messages | ديناميكي (template) | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 440 | تحديد الفيديو ${…} | messages | ديناميكي (template) | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 442 | مدة الفيديو | messages | سمة JSX | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 452 | إضافة فيديوهات من الجهاز | messages | literal عربي | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 452 | اختيار فيديوهات من الجهاز | messages | literal عربي | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 459 | إرسال ${…} عناصر | messages | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 459 | } عناصر` | messages | literal عربي | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 469 | إضافة شرح توضيحي... | messages | سمة JSX | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 470 | إضافة شرح توضيحي للوسائط | messages | سمة JSX | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 474 | جودة الصور HD | messages | سمة JSX | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 477 | عرض الوسائط مرة واحدة | messages | سمة JSX | الملف غير محوَّل |
| components/ChatMediaPicker.tsx | 482 | تعديل الصورة المحددة | messages | سمة JSX | الملف غير محوَّل |
| components/ChatPhotoEditor.tsx | 141 | تعذر حفظ الصورة المعدلة. | messages | literal عربي | الملف غير محوَّل |
| components/ChatPhotoEditor.tsx | 186 | تعديل الصورة | messages | سمة JSX | الملف غير محوَّل |
| components/ChatPhotoEditor.tsx | 198 | ارسم على الصورة | messages | سمة JSX | الملف غير محوَّل |
| components/ChatPhotoEditor.tsx | 209 | إلغاء التعديل | messages | سمة JSX | الملف غير محوَّل |
| components/ChatPhotoEditor.tsx | 210 | تعديل الصورة | messages | JSX | الملف غير محوَّل |
| components/ChatPhotoEditor.tsx | 211 | حفظ التعديلات | messages | سمة JSX | الملف غير محوَّل |
| components/ChatPhotoEditor.tsx | 217 | أدوات تعديل الصورة | messages | سمة JSX | الملف غير محوَّل |
| components/ChatPhotoEditor.tsx | 220 | رسم | messages | JSX | الملف غير محوَّل |
| components/ChatPhotoEditor.tsx | 224 | قص | messages | JSX | الملف غير محوَّل |
| components/ChatStickerMessage.tsx | 16 | ملصق | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 23 | ردود سريعة | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 24 | تعبيرات يومية للمحادثات | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 27 | قلب باليدين | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 27 | تأثر | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 27 | ضحك | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 28 | إعجاب | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 28 | بكاء | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 28 | قلب أبيض | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 29 | إعجاب | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 29 | شكراً | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 29 | لمعان | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 30 | اتفاق | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 30 | دهشة | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 30 | رائع | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 35 | مشاعر مرحة | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 36 | وجوه ومشاعر لكل موقف | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 39 | محبة | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 39 | عناق | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 39 | نعاس | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 40 | تفكير | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 40 | ضحكة محرجة | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 40 | مرح | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 41 | براءة | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 41 | إصرار | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 41 | احتفال | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 42 | لذيذ | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 42 | انبهار | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 42 | راحة | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 47 | لحظات سعيدة | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 48 | تهاني وأجواء احتفالية | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 51 | تهانينا | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 51 | عيد ميلاد | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 51 | احتفال | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 52 | نجمة | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 52 | باقة زهور | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 52 | قلب لامع | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 53 | نخب | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 53 | فوز | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 53 | هدية | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 54 | قوس قزح | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 54 | ديسكو | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 54 | بالون | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 223 | تعذر حفظ حزم الملصقات على هذا الجهاز. | messages | toast/alert | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 230 | تمت إضافة الحزمة إلى الملصقات | messages | toast/alert | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 238 | اختر ملف صورة مدعوماً. | messages | toast/alert | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 252 | ملصق مخصص | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 258 | رُفع الملصق، لكن تعذر حفظه في قائمة هذا الجهاز. | messages | toast/alert | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 265 | تم حفظ الملصق الشفاف | messages | toast/alert | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 285 | الإيموجي والملصقات | messages | سمة JSX | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 298 | نوع التعبير | messages | سمة JSX | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 300 | إيموجي | messages | JSX | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 303 | ملصقات | messages | JSX | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 307 | إضافة ملصق أو حزمة | messages | سمة JSX | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 309 | إضافة إلى الملصقات | messages | سمة JSX | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 310 | إنشاء ملصق | messages | JSX | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 311 | متجر الملصقات | messages | JSX | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 319 | فئات الإيموجي | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 319 | مجموعات الملصقات | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 322 | المستعملة مؤخراً | messages | سمة JSX | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 322 | المستعملة مؤخراً | messages | سمة JSX | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 332 | العودة إلى الملصقات | messages | سمة JSX | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 332 | العودة | messages | سمة JSX | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 335 | ملصقاتي | messages | سمة JSX | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 335 | ملصقاتي | messages | سمة JSX | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 366 | ملصقاتي المخصصة | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 366 | اختر مجموعة | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 370 | إرسال ${…} | messages | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 375 | أنشئ ملصقاً شفافاً من صورة على جهازك. | messages | JSX | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 378 | إرسال ${…} | messages | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 384 | أضف حزمة من المتجر لبدء إرسال الملصقات. | messages | JSX | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 396 | ملصقاً | messages | JSX | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 397 | مضافة | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 397 | إضافة إلى التطبيق | messages | literal عربي | الملف غير محوَّل |
| components/ChatStickerPanel.tsx | 401 | الحزم المضافة تحفظ على هذا الجهاز، ويمكن إرسال ملصقاتها مباشرة. | messages | JSX | الملف غير محوَّل |
| components/ChatVideoMessage.tsx | 203 | تشغيل الفيديو | messages | سمة JSX | الملف غير محوَّل |
| components/ChatVideoMessage.tsx | 207 | معاينة الفيديو | messages | سمة JSX | الملف غير محوَّل |
| components/ChatVideoMessage.tsx | 218 | إيقاف مؤقت | messages | literal عربي | الملف غير محوَّل |
| components/ChatVideoMessage.tsx | 218 | إعادة المحاولة | messages | literal عربي | الملف غير محوَّل |
| components/ChatVideoMessage.tsx | 218 | تشغيل | messages | literal عربي | الملف غير محوَّل |
| components/ChatVideoMessage.tsx | 234 | موضع الفيديو | messages | سمة JSX | الملف غير محوَّل |
| components/ChatVideoMessage.tsx | 239 | إلغاء الكتم | messages | literal عربي | الملف غير محوَّل |
| components/ChatVideoMessage.tsx | 239 | كتم الصوت | messages | literal عربي | الملف غير محوَّل |
| components/ChatVideoMessage.tsx | 243 | ملء الشاشة | messages | سمة JSX | الملف غير محوَّل |
| components/ChatVideoMessage.tsx | 250 | تعذر تشغيل الفيديو. اضغط إعادة المحاولة. | messages | JSX | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 198 | تعذر تشغيل الكاميرا. تحقق من الأذونات وحاول مرة أخرى. | messages | literal عربي | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 200 | تم رفض إذن الكاميرا/الميكروفون. يرجى السماح بالوصول من إعدادات المتصفح. | messages | literal عربي | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 202 | لم يتم العثور على كاميرا/ميكروفون على هذا الجهاز. | messages | literal عربي | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 204 | إعدادات الكاميرا المطلوبة غير مدعومة على هذا الجهاز. | messages | literal عربي | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 284 | هذا المتصفح/الجهاز لا يدعم تسجيل الفيديو بصيغة MP4/H.264 المطلوبة للتوافق مع جميع الأجهزة. يرجى استخدام متصفح حديث (Chrome، Firefox، Safari 14+) أو جهاز أحدث. | messages | literal عربي | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 342 | حدث خطأ أثناء التسجيل. | messages | toast/alert | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 367 | تعذر بدء التسجيل. تحقق من دعم المتصفح. | messages | toast/alert | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 457 | تعذر إرسال الفيديو: المحادثة غير جاهزة. | messages | toast/alert | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 463 | حجم الفيديو يتجاوز 25 ميغابايت. سجل مقطعاً أقصر. | messages | toast/alert | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 469 | مدة الفيديو تتجاوز 60 ثانية. سجل مقطعاً أقصر. | messages | toast/alert | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 526 | تعذر إرسال الفيديو. حاول مرة أخرى. | messages | literal عربي | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 542 | خطأ الكاميرا | messages | سمة JSX | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 547 | إغلاق | messages | JSX | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 555 | تسجيل فيديو | messages | سمة JSX | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 557 | إغلاق الكاميرا | messages | سمة JSX | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 560 | تسجيل فيديو | messages | JSX | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 565 | كتم الميكروفون | messages | literal عربي | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 565 | تفعيل الميكروفون | messages | literal عربي | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 575 | تبديل الكاميرا | messages | سمة JSX | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 593 | ● تسجيل | messages | JSX | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 608 | تقدم التسجيل | messages | سمة JSX | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 617 | بدء التسجيل | messages | سمة JSX | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 622 | ابدأ التسجيل | messages | JSX | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 629 | استئناف التسجيل | messages | literal عربي | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 629 | إيقاف مؤقت | messages | literal عربي | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 637 | إيقاف التسجيل | messages | سمة JSX | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 648 | إعادة التسجيل | messages | سمة JSX | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 652 | إعادة | messages | JSX | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 659 | عرض مرة واحدة | messages | سمة JSX | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 662 | عرض مرة واحدة | messages | JSX | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 667 | إرسال الفيديو | messages | سمة JSX | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 674 | جاري الإرسال... | messages | JSX | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 678 | إرسال | messages | JSX | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 691 | معاينة الفيديو | messages | سمة JSX | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 693 | إغلاق المعاينة | messages | سمة JSX | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 696 | معاينة الفيديو | messages | JSX | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 703 | عرض مرة واحدة | messages | سمة JSX | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 706 | عرض مرة واحدة | messages | JSX | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 717 | معاينة الفيديو المسجل | messages | سمة JSX | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 729 | إعادة التسجيل | messages | سمة JSX | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 734 | إعادة | messages | JSX | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 739 | إرسال الفيديو | messages | سمة JSX | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 746 | جاري الإرسال... | messages | JSX | الملف غير محوَّل |
| components/ChatVideoRecorder.tsx | 750 | إرسال | messages | JSX | الملف غير محوَّل |
| components/CloseFriendsSheet.tsx | 139 | تعذر حفظ قائمة الأصدقاء المقربين | common | toast/alert | الملف غير محوَّل |
| components/CloseFriendsSheet.tsx | 157 | تعذر تحديث بعض الأصدقاء المقربين | common | toast/alert | الملف غير محوَّل |
| components/CloseFriendsSheet.tsx | 163 | تم حفظ قائمة الأصدقاء المقربين | common | toast/alert | الملف غير محوَّل |
| components/CloseFriendsSheet.tsx | 167 | تعذر حفظ قائمة الأصدقاء المقربين | common | toast/alert | الملف غير محوَّل |
| components/CloseFriendsSheet.tsx | 186 | الأصدقاء المقربون | common | JSX | الملف غير محوَّل |
| components/CloseFriendsSheet.tsx | 196 | جارٍ الحفظ… | common | literal عربي | الملف غير محوَّل |
| components/CloseFriendsSheet.tsx | 196 | تم | common | literal عربي | الملف غير محوَّل |
| components/CloseFriendsSheet.tsx | 198 | إغلاق | common | سمة JSX | الملف غير محوَّل |
| components/CloseFriendsSheet.tsx | 211 | ابحث عن الأصدقاء المتبادلين | common | سمة JSX | الملف غير محوَّل |
| components/CloseFriendsSheet.tsx | 215 | تظهر هنا الحسابات التي تتابعك وتتابعها. لا يُرسل إشعار عند تعديل القائمة. | common | JSX | الملف غير محوَّل |
| components/CloseFriendsSheet.tsx | 222 | تعذر تحميل القائمة. حاول مرة أخرى. | common | JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 182 | تعذر الاتصال بالحسابات الآن. | common | literal عربي | الملف غير محوَّل |
| components/CreatePostModal.tsx | 205 | تعذر تحميل الحسابات. حاول مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| components/CreatePostModal.tsx | 218 | تعذر تحميل الحسابات. حاول مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| components/CreatePostModal.tsx | 239 | أدخل اسم المكان أو عنوانه. | common | literal عربي | الملف غير محوَّل |
| components/CreatePostModal.tsx | 239 | أدخل رابطاً لإضافته. | common | literal عربي | الملف غير محوَّل |
| components/CreatePostModal.tsx | 258 | أدخل رابطاً صحيحاً يبدأ بـ https:// أو http://. | common | literal عربي | الملف غير محوَّل |
| components/CreatePostModal.tsx | 265 | الموقع غير متاح على هذا الجهاز. أدخل المكان يدوياً. | common | literal عربي | الملف غير محوَّل |
| components/CreatePostModal.tsx | 275 | موقعي الحالي | common | literal عربي | الملف غير محوَّل |
| components/CreatePostModal.tsx | 280 | تعذر تحديد موقعك. أدخل اسم المكان يدوياً. | common | literal عربي | الملف غير محوَّل |
| components/CreatePostModal.tsx | 301 | إغلاق إنشاء المنشور | common | سمة JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 308 | إنشاء منشور | common | سمة JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 326 | إغلاق إنشاء المنشور | common | سمة JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 340 | معاينة الصورة المحددة | common | سمة JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 353 | إزالة الملف | common | سمة JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 367 | صور | common | literal عربي | الملف غير محوَّل |
| components/CreatePostModal.tsx | 367 | مقاطع | common | literal عربي | الملف غير محوَّل |
| components/CreatePostModal.tsx | 379 | اكتب وصفاً للمنشور... | common | سمة JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 380 | اكتب وصفاً للمنشور | common | سمة JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 388 | نوع المنشور | common | سمة JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 391 | اختيار صورة للمنشور | common | سمة JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 396 | صورة | common | JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 400 | اختيار فيديو للمنشور | common | سمة JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 405 | فيديو | common | JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 408 | نص | common | JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 413 | وجهة النشر | common | سمة JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 414 | مكان ظهور المنشور | common | JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 415 | وجهة النشر | common | سمة JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 422 | الواجهة الرئيسية | common | JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 430 | الريلز | common | JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 434 | سيُنشر كريل بصري — أضف موسيقى من زر الموسيقى ليصاحب الصورة. | common | JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 448 | إضافة موقع | common | literal عربي | الملف غير محوَّل |
| components/CreatePostModal.tsx | 448 | إضافة رابط | common | literal عربي | الملف غير محوَّل |
| components/CreatePostModal.tsx | 448 | الإشارة إلى حساب | common | literal عربي | الملف غير محوَّل |
| components/CreatePostModal.tsx | 450 | طي أدوات الوسوم | common | سمة JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 463 | ابحث بالاسم أو اسم المستخدم | common | سمة JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 506 | اسم المكان أو عنوانه | common | literal عربي | الملف غير محوَّل |
| components/CreatePostModal.tsx | 506 | example.com أو https://... | common | literal عربي | الملف غير محوَّل |
| components/CreatePostModal.tsx | 510 | إضافة | common | JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 523 | جارٍ تحديد الموقع... | common | literal عربي | الملف غير محوَّل |
| components/CreatePostModal.tsx | 523 | استخدم موقعي الحالي | common | literal عربي | الملف غير محوَّل |
| components/CreatePostModal.tsx | 535 | خلفية تلقائية مولّدة من الصوت — انشرها فوراً أو استبدلها بفيديو/صورة. | common | JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 544 | تغيير الوسائط | common | JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 553 | إزالة الخلفية | common | JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 569 | إيقاف معاينة الصوت | common | literal عربي | الملف غير محوَّل |
| components/CreatePostModal.tsx | 569 | تشغيل معاينة الصوت | common | literal عربي | الملف غير محوَّل |
| components/CreatePostModal.tsx | 578 | تغيير الصوت | common | سمة JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 582 | تغيير | common | JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 587 | إزالة الصوت | common | سمة JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 596 | صاحب الصوت: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| components/CreatePostModal.tsx | 596 | صوت من المكتبة | common | literal عربي | الملف غير محوَّل |
| components/CreatePostModal.tsx | 619 | إضافة موقع | common | سمة JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 620 | الموقع | common | سمة JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 628 | إضافة رابط | common | سمة JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 629 | رابط | common | سمة JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 637 | الإشارة إلى شخص | common | سمة JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 638 | منشن | common | سمة JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 646 | اختيار صوت من مكتبة الأصوات | common | سمة JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 647 | موسيقى | common | سمة JSX | الملف غير محوَّل |
| components/CreatePostModal.tsx | 662 | جاري النشر… | common | literal عربي | الملف غير محوَّل |
| components/CreatePostModal.tsx | 662 | نشر | common | literal عربي | الملف غير محوَّل |
| components/CustomAllowedCommentersModal.tsx | 118 | إغلاق اختيار المعلقين | common | سمة JSX | الملف غير محوَّل |
| components/CustomAllowedCommentersModal.tsx | 127 | أشخاص مسموح لهم بالتعليق | common | JSX | الملف غير محوَّل |
| components/CustomAllowedCommentersModal.tsx | 128 | اختر من بين الحسابات ذات المتابعة المتبادلة | common | JSX | الملف غير محوَّل |
| components/CustomAllowedCommentersModal.tsx | 132 | إغلاق | common | سمة JSX | الملف غير محوَّل |
| components/CustomAllowedCommentersModal.tsx | 145 | ابحث بالاسم أو اسم المستخدم | common | سمة JSX | الملف غير محوَّل |
| components/CustomAllowedCommentersModal.tsx | 153 | تعذر تحميل الأصدقاء المتبادلين. تحقق من الاتصال ثم حاول مرة أخرى. | common | JSX | الملف غير محوَّل |
| components/CustomAllowedCommentersModal.tsx | 191 | حفظ الاختيار | common | JSX | الملف غير محوَّل |
| components/DefaultAvatar.tsx | 25 | الصورة الافتراضية للملف الشخصي | common | سمة JSX | الملف غير محوَّل |
| components/EarnFreeAdButton.tsx | 89 | اكسب مجاناً | common | literal عربي | الملف غير محوَّل |
| components/EditPostSheet.tsx | 50 | تعديل المنشور | common | JSX | الملف غير محوَّل |
| components/EditPostSheet.tsx | 56 | إغلاق | common | سمة JSX | الملف غير محوَّل |
| components/EditPostSheet.tsx | 69 | ماذا يدور في ذهنك؟ قم بتعديل منشورك هنا... | common | سمة JSX | الملف غير محوَّل |
| components/EditPostSheet.tsx | 70 | نص المنشور | common | سمة JSX | الملف غير محوَّل |
| components/EditPostSheet.tsx | 76 | استبدال | common | JSX | الملف غير محوَّل |
| components/EditPostSheet.tsx | 76 | الصورة | common | literal عربي | الملف غير محوَّل |
| components/EditPostSheet.tsx | 76 | الفيديو | common | literal عربي | الملف غير محوَّل |
| components/EditPostSheet.tsx | 76 | بملف من النوع نفسه | common | JSX | الملف غير محوَّل |
| components/EditPostSheet.tsx | 88 | إلغاء | common | JSX | الملف غير محوَّل |
| components/EditPostSheet.tsx | 91 | جارٍ الحفظ... | common | literal عربي | الملف غير محوَّل |
| components/EditPostSheet.tsx | 91 | حفظ التعديلات | common | literal عربي | الملف غير محوَّل |
| components/EmptyState.tsx | 8 | لا يوجد | common | سمة JSX | الملف غير محوَّل |
| components/EmptyState.tsx | 12 | لا يوجد | common | JSX | الملف غير محوَّل |
| components/ExpandablePostText.tsx | 79 | عرض أقل | common | literal عربي | الملف غير محوَّل |
| components/ExpandablePostText.tsx | 79 | عرض المزيد | common | literal عربي | الملف غير محوَّل |
| components/FeedReelViewer.tsx | 201 | استعراض فيديوهات التغذية | reels | سمة JSX | الملف غير محوَّل |
| components/FollowButton.tsx | 102 | سبق إرسال طلب المتابعة | common | literal عربي | الملف غير محوَّل |
| components/FollowButton.tsx | 102 | تم إرسال طلب المتابعة | common | literal عربي | الملف غير محوَّل |
| components/FollowButton.tsx | 122 | تعذرت تحديث حالة المتابعة. حاول مرة أخرى. | common | toast/alert | الملف غير محوَّل |
| components/FollowButton.tsx | 130 | أتابع | common | literal عربي | الملف غير محوَّل |
| components/FollowButton.tsx | 132 | إلغاء طلب المتابعة | common | literal عربي | الملف غير محوَّل |
| components/FollowButton.tsx | 134 | رد المتابعة | common | literal عربي | الملف غير محوَّل |
| components/FollowButton.tsx | 136 | طلب متابعة | common | literal عربي | الملف غير محوَّل |
| components/FollowButton.tsx | 137 | متابعة | common | literal عربي | الملف غير محوَّل |
| components/FollowButton.tsx | 149 | إلغاء المتابعة | common | literal عربي | الملف غير محوَّل |
| components/FollowButton.tsx | 151 | إلغاء طلب المتابعة | common | literal عربي | الملف غير محوَّل |
| components/FollowButton.tsx | 153 | رد المتابعة | common | literal عربي | الملف غير محوَّل |
| components/FollowButton.tsx | 155 | طلب متابعة | common | literal عربي | الملف غير محوَّل |
| components/FollowButton.tsx | 156 | متابعة | common | literal عربي | الملف غير محوَّل |
| components/FollowListView.tsx | 35 | أتابع | common | literal عربي | الملف غير محوَّل |
| components/FollowListView.tsx | 36 | المتابعون | common | literal عربي | الملف غير محوَّل |
| components/FollowListView.tsx | 236 | رجوع | common | سمة JSX | الملف غير محوَّل |
| components/FollowListView.tsx | 243 | قوائم المتابعة | common | سمة JSX | الملف غير محوَّل |
| components/FollowRequestsSection.tsx | 35 | أحمد | common | literal عربي | الملف غير محوَّل |
| components/FollowRequestsSection.tsx | 36 | أحمد | common | literal عربي | الملف غير محوَّل |
| components/FollowRequestsSection.tsx | 49 | سارة | common | literal عربي | الملف غير محوَّل |
| components/FollowRequestsSection.tsx | 50 | سارة | common | literal عربي | الملف غير محوَّل |
| components/FollowRequestsSection.tsx | 159 | تعذر تحميل طلبات المتابعة. حاول مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| components/FollowRequestsSection.tsx | 244 | تعذر حفظ طلبات المتابعة كمقروءة. | common | literal عربي | الملف غير محوَّل |
| components/FollowRequestsSection.tsx | 280 | تعذر الرد على طلب المتابعة: دالة القبول غير مثبّتة في قاعدة البيانات. طبّق ملف الترحيل 20270204000000. | common | literal عربي | الملف غير محوَّل |
| components/FollowRequestsSection.tsx | 282 | تعذر قبول طلب المتابعة. حاول مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| components/FollowRequestsSection.tsx | 283 | تعذر رفض طلب المتابعة. حاول مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| components/FollowRequestsSection.tsx | 320 | فتح طلبات المتابعة${…} | common | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/FollowRequestsSection.tsx | 320 | ، ${…} طلب جديد | common | ديناميكي (template) | الملف غير محوَّل |
| components/FollowRequestsSection.tsx | 320 | } طلب جديد` | common | literal عربي | الملف غير محوَّل |
| components/FollowRequestsSection.tsx | 326 | طلبات المتابعة | common | JSX | الملف غير محوَّل |
| components/FollowRequestsSection.tsx | 350 | العودة إلى الإشعارات | common | سمة JSX | الملف غير محوَّل |
| components/FollowRequestsSection.tsx | 354 | طلبات المتابعة | common | JSX | الملف غير محوَّل |
| components/FollowRequestsSection.tsx | 360 | إغلاق طلبات المتابعة | common | سمة JSX | الملف غير محوَّل |
| components/FollowRequestsSection.tsx | 404 | قبول | common | JSX | الملف غير محوَّل |
| components/FollowRequestsSection.tsx | 410 | رفض | common | JSX | الملف غير محوَّل |
| components/GlobalErrorDiagnostics.tsx | 206 | وحدة تشخيص الوسائط غير متوفرة في هذه النسخة — لا يؤثر ذلك على التطبيق. | errors | literal عربي | الملف غير محوَّل |
| components/GlobalErrorDiagnostics.tsx | 214 | الخادم حيّ (HTTP ${…}) — الإصدار: ${…}${…} | errors | ديناميكي (template) | الملف غير محوَّل |
| components/GlobalErrorDiagnostics.tsx | 214 | }) — الإصدار: ${ | errors | literal عربي | الملف غير محوَّل |
| components/GlobalErrorDiagnostics.tsx | 214 | — نقطة التوقيع: HTTP ${…} | errors | ديناميكي (template) | الملف غير محوَّل |
| components/GlobalErrorDiagnostics.tsx | 215 | الخادم غير مستجيب (رفع=HTTP ${…}، توقيع=HTTP ${…}) — انتظر انتهاء إقلاع الخادم ثم أعد الفحص | errors | ديناميكي (template) | الملف غير محوَّل |
| components/GlobalErrorDiagnostics.tsx | 215 | }، توقيع=HTTP ${ | errors | literal عربي | الملف غير محوَّل |
| components/GlobalErrorDiagnostics.tsx | 215 | }) — انتظر انتهاء إقلاع الخادم ثم أعد الفحص` | errors | literal عربي | الملف غير محوَّل |
| components/GlobalErrorDiagnostics.tsx | 218 | فشل الفحص الحي. | errors | literal عربي | الملف غير محوَّل |
| components/GlobalErrorDiagnostics.tsx | 239 | لوحة التشخيص | errors | سمة JSX | الملف غير محوَّل |
| components/GlobalErrorDiagnostics.tsx | 241 | لوحة التشخيص | errors | JSX | الملف غير محوَّل |
| components/GlobalErrorDiagnostics.tsx | 251 | لوحة تشخيص الأخطاء الشاملة | errors | JSX | الملف غير محوَّل |
| components/GlobalErrorDiagnostics.tsx | 255 | إغلاق | errors | سمة JSX | الملف غير محوَّل |
| components/GlobalErrorDiagnostics.tsx | 263 | client (واجهة): | errors | JSX | الملف غير محوَّل |
| components/GlobalErrorDiagnostics.tsx | 264 | server (خادم): | errors | JSX | الملف غير محوَّل |
| components/GlobalErrorDiagnostics.tsx | 264 | غير معروف — اضغط فحص الخادم الآن | errors | literal عربي | الملف غير محوَّل |
| components/GlobalErrorDiagnostics.tsx | 265 | آخر | errors | JSX | الملف غير محوَّل |
| components/GlobalErrorDiagnostics.tsx | 265 | خطأ مسجل من كل الشاشات | errors | JSX | الملف غير محوَّل |
| components/GlobalErrorDiagnostics.tsx | 276 | لا توجد أخطاء مسجلة بعد. عند حدوث أي فشل في أي شاشة سيظهر هنا تلقائياً. | errors | JSX | الملف غير محوَّل |
| components/GlobalErrorDiagnostics.tsx | 282 | التفاصيل: ${…} | errors | ديناميكي (template) | الملف غير محوَّل |
| components/GlobalErrorDiagnostics.tsx | 282 | التلميح: ${…} | errors | ديناميكي (template) | الملف غير محوَّل |
| components/GlobalErrorDiagnostics.tsx | 292 | جارٍ الفحص… | errors | literal عربي | الملف غير محوَّل |
| components/GlobalErrorDiagnostics.tsx | 292 | فحص الخادم الآن | errors | literal عربي | الملف غير محوَّل |
| components/GlobalErrorDiagnostics.tsx | 296 | تم النسخ ✓ | errors | literal عربي | الملف غير محوَّل |
| components/GlobalErrorDiagnostics.tsx | 296 | نسخ التقرير الكامل | errors | literal عربي | الملف غير محوَّل |
| components/GlobalErrorDiagnostics.tsx | 306 | تفريغ السجل | errors | JSX | الملف غير محوَّل |
| components/GlobalErrorToast.tsx | 56 | عرض التفاصيل التقنية ونسخها | errors | JSX | الملف غير محوَّل |
| components/GlobalErrorToast.tsx | 60 | التشخيص التقني | errors | JSX | الملف غير محوَّل |
| components/GlobalErrorToast.tsx | 67 | إغلاق التنبيه | errors | سمة JSX | الملف غير محوَّل |
| components/GoldCoin.tsx | 24 | عملة ذهبية | common | سمة JSX | الملف غير محوَّل |
| components/HighlightCoverCropper.tsx | 42 | تعديل غلاف أبرز القصص | common | literal عربي | الملف غير محوَّل |
| components/HighlightCoverCropper.tsx | 207 | تعذر حفظ الصورة. | common | literal عربي | الملف غير محوَّل |
| components/HighlightCoverCropper.tsx | 234 | تعذر فتح الصورة على هذا الجهاز. اختر صورة JPEG أو PNG — صيغة HEIC قد لا تُفكَّك في هذا المتصفح. | common | literal عربي | الملف غير محوَّل |
| components/HighlightCoverCropper.tsx | 248 | إلغاء الاقتصاص | common | سمة JSX | الملف غير محوَّل |
| components/HighlightCoverCropper.tsx | 254 | اسحب بإصبعك للتحريك، واستخدم إصبعين للتكبير والتصغير | common | JSX | الملف غير محوَّل |
| components/HighlightCoverCropper.tsx | 259 | إلغاء | common | JSX | الملف غير محوَّل |
| components/HighlightCoverCropper.tsx | 261 | جارٍ تجهيز الصورة... | common | literal عربي | الملف غير محوَّل |
| components/HighlightCoverCropper.tsx | 261 | تم | common | literal عربي | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 272 | تعذر تحميل الحسابات. حاول مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 283 | تعذر تحميل الحسابات. حاول مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 465 | تعذر تجهيز الصور. حاول مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 501 | أدخل اسم المكان أو عنوانه. | common | literal عربي | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 512 | الموقع غير متاح على هذا الجهاز. أدخل المكان يدوياً. | common | literal عربي | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 520 | موقعي الحالي | common | literal عربي | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 526 | تعذر تحديد موقعك. أدخل اسم المكان يدوياً. | common | literal عربي | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 533 | إنشاء منشور | common | سمة JSX | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 536 | إلغاء إنشاء المنشور | common | سمة JSX | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 539 | } من ${ | common | literal عربي | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 539 | إنشاء منشور | common | literal عربي | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 541 | جارٍ النشر... | common | literal عربي | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 541 | نشر | common | literal عربي | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 553 | تغيير الصوت من مكتبة الأصوات | common | سمة JSX | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 562 | إزالة الصوت | common | سمة JSX | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 590 | حرّك الصورة داخل إطار القص واضبط التكبير | common | literal عربي | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 590 | معاينة الصورة بأبعادها الأصلية | common | literal عربي | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 595 | الصورة ${…} | common | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 618 | ضبط الصورة من الزاوية ${…} | common | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 636 | التنقل بين الصور | common | سمة JSX | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 641 | عرض الصورة ${…} | common | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 659 | اكتب وصفاً للمنشور... #هاشتاغ @إشارة | common | سمة JSX | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 660 | اكتب وصفاً للمنشور | common | سمة JSX | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 677 | مكان ظهور المنشور | common | سمة JSX | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 684 | الواجهة | common | JSX | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 692 | الريلز | common | JSX | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 702 | قص | common | JSX | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 710 | موسيقى | common | JSX | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 719 | إشارة | common | JSX | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 728 | موقع | common | JSX | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 738 | اضغط لتشغيل الصوت | common | JSX | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 746 | قص وتعديل الصورة | common | JSX | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 747 | طي أداة القص | common | سمة JSX | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 751 | قالب القص | common | سمة JSX | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 765 | تصغير الصورة | common | سمة JSX | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 770 | تكبير الصورة داخل إطار القص | common | سمة JSX | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 778 | تكبير الصورة | common | سمة JSX | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 782 | تُعرض الصورة بكامل أبعادها ما لم تختر قالب قص — اسحب الصورة داخل الإطار أو استخدم الزوايا | common | JSX | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 790 | الإشارة إلى حساب | common | JSX | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 791 | طي أداة الإشارة | common | سمة JSX | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 801 | ابحث بالاسم أو اسم المستخدم | common | سمة JSX | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 807 | جارٍ البحث... | common | JSX | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 828 | لا نتائج مطابقة. | common | JSX | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 839 | إضافة موقع | common | JSX | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 840 | طي أداة الموقع | common | سمة JSX | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 852 | اسم المكان أو عنوانه | common | سمة JSX | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 856 | إضافة | common | JSX | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 866 | جارٍ تحديد الموقع... | common | literal عربي | الملف غير محوَّل |
| components/ImagePreviewModal.jsx | 866 | استخدم موقعي الحالي | common | literal عربي | الملف غير محوَّل |
| components/LikesListSheet.tsx | 29 | مستخدم | common | literal عربي | الملف غير محوَّل |
| components/LikesListSheet.tsx | 154 | مستخدم | common | literal عربي | الملف غير محوَّل |
| components/LikesListSheet.tsx | 190 | الإعجابات | common | سمة JSX | الملف غير محوَّل |
| components/LikesListSheet.tsx | 203 | الإعجابات | common | سمة JSX | الملف غير محوَّل |
| components/LikesListSheet.tsx | 243 | إغلاق الإعجابات | common | سمة JSX | الملف غير محوَّل |
| components/LikesListSheet.tsx | 247 | الإعجابات | common | JSX | الملف غير محوَّل |
| components/LikesListSheet.tsx | 255 | تعذر تحميل قائمة الإعجابات. | common | JSX | الملف غير محوَّل |
| components/LikesListSheet.tsx | 267 | الملف الشخصي لـ ${…} | common | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/LikesListSheet.tsx | 296 | اسم المستخدم غير متاح | common | literal عربي | الملف غير محوَّل |
| components/LikesListSheet.tsx | 301 | اسم المستخدم غير متاح | common | literal عربي | الملف غير محوَّل |
| components/MediaDiagnosticAlert.tsx | 160 | تشخيص الوسائط | common | JSX | الملف غير محوَّل |
| components/MediaDiagnosticAlert.tsx | 165 | المرحلة: [ | common | JSX | الملف غير محوَّل |
| components/MediaDiagnosticAlert.tsx | 167 | ختم البناء: | common | JSX | الملف غير محوَّل |
| components/MediaDiagnosticAlert.tsx | 167 | — إن كان قديماً فالمتصفح يخدّم حزمة سابقة | common | JSX | الملف غير محوَّل |
| components/MediaDiagnosticAlert.tsx | 172 | تم نسخ التفاصيل ✓ | common | literal عربي | الملف غير محوَّل |
| components/MediaDiagnosticAlert.tsx | 172 | نسخ تفاصيل الخطأ | common | literal عربي | الملف غير محوَّل |
| components/MediaDiagnosticAlert.tsx | 175 | إغلاق | common | JSX | الملف غير محوَّل |
| components/MediaPickerModal.jsx | 65 | اختيار الصور | common | سمة JSX | الملف غير محوَّل |
| components/MediaPickerModal.jsx | 67 | تأكيد الاختيار | common | سمة JSX | الملف غير محوَّل |
| components/MediaPickerModal.jsx | 67 | تأكيد الاختيار | common | سمة JSX | الملف غير محوَّل |
| components/MediaPickerModal.jsx | 71 | نوع الوسائط | common | سمة JSX | الملف غير محوَّل |
| components/MediaPickerModal.jsx | 79 | المجموعات | common | JSX | الملف غير محوَّل |
| components/MediaPickerModal.jsx | 88 | الصور | common | JSX | الملف غير محوَّل |
| components/MediaPickerModal.jsx | 92 | إغلاق | common | سمة JSX | الملف غير محوَّل |
| components/MediaPickerModal.jsx | 92 | إغلاق | common | سمة JSX | الملف غير محوَّل |
| components/MediaPickerModal.jsx | 106 | إلغاء تحديد الصورة | common | literal عربي | الملف غير محوَّل |
| components/MediaPickerModal.jsx | 106 | تحديد الصورة | common | literal عربي | الملف غير محوَّل |
| components/MediaPickerModal.jsx | 109 | صورة من الجهاز | common | literal عربي | الملف غير محوَّل |
| components/MediaPickerModal.jsx | 119 | اختيار صور من الجهاز | common | JSX | الملف غير محوَّل |
| components/MediaPickerModal.jsx | 133 | إضافة صور من الجهاز | common | سمة JSX | الملف غير محوَّل |
| components/MediaPickerModal.jsx | 133 | إضافة صور من الجهاز | common | سمة JSX | الملف غير محوَّل |
| components/MediaPickerModal.jsx | 137 | إظهار ما تم تحديده ( | common | JSX | الملف غير محوَّل |
| components/MediaPickerModal.jsx | 139 | المجموعات | common | سمة JSX | الملف غير محوَّل |
| components/MediaPickerModal.jsx | 139 | عرض المجموعات | common | سمة JSX | الملف غير محوَّل |
| components/MessageAttachmentSheet.tsx | 149 | قاعدة البيانات غير مهيأة. | common | toast/alert | الملف غير محوَّل |
| components/MessageAttachmentSheet.tsx | 172 | تم إرسال المستند | common | toast/alert | الملف غير محوَّل |
| components/MessageAttachmentSheet.tsx | 175 | تعذر إرسال المستند. تحقق من الاتصال وحاول مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| components/MessageAttachmentSheet.tsx | 183 | قاعدة البيانات غير مهيأة. | common | toast/alert | الملف غير محوَّل |
| components/MessageAttachmentSheet.tsx | 204 | تم إرسال الموقع | common | toast/alert | الملف غير محوَّل |
| components/MessageAttachmentSheet.tsx | 207 | تعذر إرسال الموقع. تحقق من الاتصال وحاول مرة أخرى. | common | toast/alert | الملف غير محوَّل |
| components/MessageAttachmentSheet.tsx | 230 | اختيار مستند لإرساله | common | سمة JSX | الملف غير محوَّل |
| components/MessageAttachmentSheet.tsx | 241 | المرفقات | common | سمة JSX | الملف غير محوَّل |
| components/MessageAttachmentSheet.tsx | 260 | إغلاق المرفقات | common | سمة JSX | الملف غير محوَّل |
| components/MessageAttachmentSheet.tsx | 270 | الموقع | common | JSX | الملف غير محوَّل |
| components/MessageAttachmentSheet.tsx | 274 | مستند | common | JSX | الملف غير محوَّل |
| components/MessageAttachmentSheet.tsx | 281 | إرسال الموقع | common | سمة JSX | الملف غير محوَّل |
| components/MessageAttachmentSheet.tsx | 283 | العودة إلى المرفقات | common | سمة JSX | الملف غير محوَّل |
| components/MessageAttachmentSheet.tsx | 284 | إرسال الموقع | common | JSX | الملف غير محوَّل |
| components/MessageAttachmentSheet.tsx | 289 | خريطة موقعك الحالي | common | سمة JSX | الملف غير محوَّل |
| components/MessageAttachmentSheet.tsx | 292 | جارٍ تحديد موقعك الحالي… | common | JSX | الملف غير محوَّل |
| components/MessageAttachmentSheet.tsx | 292 | تعذر تحديد موقعك. تحقق من إذن الموقع ثم اضغط إعادة المحاولة. | common | JSX | الملف غير محوَّل |
| components/MessageAttachmentSheet.tsx | 309 | إعادة المحاولة | common | JSX | الملف غير محوَّل |
| components/MessageAttachmentSheet.tsx | 311 | توضيح / ملاحظة (اختياري) | common | JSX | الملف غير محوَّل |
| components/MessageAttachmentSheet.tsx | 312 | أضف ملاحظة للموقع… | common | سمة JSX | الملف غير محوَّل |
| components/MessageAttachmentSheet.tsx | 314 | عرض الخريطة عبر OpenStreetMap | common | JSX | الملف غير محوَّل |
| components/MessageAttachmentSheet.tsx | 318 | إرسال الموقع | common | JSX | الملف غير محوَّل |
| components/MessagesDiagnosticUI.tsx | 237 | تقرير تشخيص فتح محادثة الرسائل (مؤقت — لا يحتوي على بيانات شخصية) | common | literal عربي | الملف غير محوَّل |
| components/MessagesDiagnosticUI.tsx | 238 | تم الإنشاء: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| components/MessagesDiagnosticUI.tsx | 239 | عدد المدخلات: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| components/MessagesDiagnosticUI.tsx | 244 | بدء | common | literal عربي | الملف غير محوَّل |
| components/MessagesDiagnosticUI.tsx | 245 | انتهاء | common | literal عربي | الملف غير محوَّل |
| components/MessagesDiagnosticUI.tsx | 246 | خطأ | common | literal عربي | الملف غير محوَّل |
| components/MessagesDiagnosticUI.tsx | 249 | الخطأ: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| components/MessagesDiagnosticUI.tsx | 309 | تشخيص فتح المحادثة | common | سمة JSX | الملف غير محوَّل |
| components/MessagesDiagnosticUI.tsx | 312 | تشخيص الفتح | common | JSX | الملف غير محوَّل |
| components/MessagesDiagnosticUI.tsx | 322 | تشخيص فتح المحادثة (مؤقت) | common | JSX | الملف غير محوَّل |
| components/MessagesDiagnosticUI.tsx | 326 | إغلاق | common | سمة JSX | الملف غير محوَّل |
| components/MessagesDiagnosticUI.tsx | 334 | المسار: /messages/:userId | common | JSX | الملف غير محوَّل |
| components/MessagesDiagnosticUI.tsx | 335 | عدد المدخلات المسجلة: | common | JSX | الملف غير محوَّل |
| components/MessagesDiagnosticUI.tsx | 336 | يتحدث تلقائياً عند إضافة مدخل أو مسح السجل | common | JSX | الملف غير محوَّل |
| components/MessagesDiagnosticUI.tsx | 341 | السجل التشخيصي فارغ بعد. افتح محادثة (`/messages/:userId`) لتسجيل مراحل الفتح. | common | JSX | الملف غير محوَّل |
| components/MessagesDiagnosticUI.tsx | 348 | بدء | common | literal عربي | الملف غير محوَّل |
| components/MessagesDiagnosticUI.tsx | 348 | انتهاء | common | literal عربي | الملف غير محوَّل |
| components/MessagesDiagnosticUI.tsx | 348 | خطأ | common | literal عربي | الملف غير محوَّل |
| components/MessagesDiagnosticUI.tsx | 354 | الخطأ: | common | JSX | الملف غير محوَّل |
| components/MessagesDiagnosticUI.tsx | 359 | مدخل # | common | JSX | الملف غير محوَّل |
| components/MessagesDiagnosticUI.tsx | 370 | تم النسخ ✓ | common | literal عربي | الملف غير محوَّل |
| components/MessagesDiagnosticUI.tsx | 372 | تعذر النسخ | common | literal عربي | الملف غير محوَّل |
| components/MessagesDiagnosticUI.tsx | 373 | نسخ تقرير التشخيص | common | literal عربي | الملف غير محوَّل |
| components/MessagesDiagnosticUI.tsx | 377 | مسح السجل | common | JSX | الملف غير محوَّل |
| components/MessagesDiagnosticUI.tsx | 382 | هذا السجل مؤقت وآمن: لا يُسجل محتوى الرسائل ولا أسماء المستخدمين ولا معرفات الحسابات ولا رموز المصادقة. يُعرض فقط عند تفعيل معامل الرابط `?aaniDiagnostic` ولا ي | common | JSX | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 278 | إعدادات الاتصال بقاعدة البيانات غير مكتملة. | common | literal عربي | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 305 | تعذر تحميل الأشخاص القريبين. تحقق من الاتصال ثم أعد المحاولة. | common | literal عربي | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 546 | تعذر تحميل الأقضية. تحقق من الاتصال. | common | literal عربي | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 551 | تعذر تحميل المحافظات. تحقق من الاتصال. | common | literal عربي | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 653 | تعذر تحديد محافظتك من الموقع الجديد. حاول مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 689 | تعذر تغيير الظهور قبل تحميل ملفك. حاول مرة أخرى. | common | toast/alert | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 693 | إعدادات الاتصال بقاعدة البيانات غير مكتملة. | common | toast/alert | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 706 | تعذر تشغيل الظهور. حاول مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 706 | تعذر إيقاف الظهور. حاول مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 711 | أصبح ملفك ظاهراً لمن حولك. | common | literal عربي | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 711 | تم إخفاء ملفك من قائمة الأشخاص القريبين. | common | literal عربي | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 745 | الأشخاص القريبون | common | سمة JSX | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 748 | رجوع | common | سمة JSX | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 751 | الأشخاص القريبون | common | JSX | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 755 | الظهور | common | JSX | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 760 | الظهور في قائمة الأشخاص القريبين | common | سمة JSX | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 767 | لم تُحدد منطقتك | common | literal عربي | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 768 | اختيار الموقع${…} | common | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 775 | لم تُحدد منطقتك | common | literal عربي | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 780 | فلترة المنطقة | common | سمة JSX | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 785 | المستوى الإداري الأعلى | common | سمة JSX | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 812 | إعادة المحاولة | common | JSX | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 833 | لا يوجد أشخاص في هذه المنطقة حالياً. | common | literal عربي | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 834 | لم نتمكن من تحديد منطقتك. اضغط اسم المنطقة بجانب «الظهور» لاختيارها. | common | literal عربي | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 838 | عرض المستوى الأعلى | common | JSX | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 880 | اختيار الموقع | common | سمة JSX | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 885 | إغلاق | common | سمة JSX | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 889 | قائمة المحافظات | common | سمة JSX | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 904 | العراق | common | JSX | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 907 | العراق | common | JSX | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 922 | ابحث في ${…}... | common | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 923 | بحث في ${…} | common | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 936 | جارٍ التحميل… | common | JSX | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 940 | لا نتائج مطابقة. | common | JSX | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 970 | جارٍ تحديد الموقع… | common | literal عربي | الملف غير محوَّل |
| components/NearbyUsersSheet.tsx | 970 | إعادة تعيين الموقع | common | literal عربي | الملف غير محوَّل |
| components/NotificationsModal.tsx | 221 | مكالمة صوتية | notifications | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| components/NotificationsModal.tsx | 221 | أرسل لك رسالة | notifications | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| components/PasswordRecoverySheet.tsx | 52 | إعدادات الاتصال بقاعدة البيانات غير مكتملة. | auth | toast/alert | الملف غير محوَّل |
| components/PasswordRecoverySheet.tsx | 56 | اختر كلمة مرور من ${…} أحرف على الأقل. | auth | toast/alert (ديناميكي) | الملف غير محوَّل |
| components/PasswordRecoverySheet.tsx | 56 | اختر كلمة مرور من ${…} أحرف على الأقل. | auth | ديناميكي (template) | الملف غير محوَّل |
| components/PasswordRecoverySheet.tsx | 56 | } أحرف على الأقل.` | auth | literal عربي | الملف غير محوَّل |
| components/PasswordRecoverySheet.tsx | 60 | كلمتا المرور غير متطابقتين. | auth | toast/alert | الملف غير محوَّل |
| components/PasswordRecoverySheet.tsx | 72 | تم تعيين كلمة المرور. جلستك ما زالت قائمة. | auth | toast/alert | الملف غير محوَّل |
| components/PasswordRecoverySheet.tsx | 74 | تعذر تعيين كلمة المرور. اطلب رابط تحقق جديداً ثم حاول مجدداً. | auth | literal عربي | الملف غير محوَّل |
| components/PasswordRecoverySheet.tsx | 90 | تعيين كلمة مرور جديدة | auth | JSX | الملف غير محوَّل |
| components/PasswordRecoverySheet.tsx | 92 | تحققنا من ملكية بريد الحساب عبر الرابط. اختر كلمة مرور جديدة — جلستك على هذا الجهاز تبقى مفتوحة. | auth | JSX | الملف غير محوَّل |
| components/PasswordRecoverySheet.tsx | 96 | كلمة المرور الجديدة | auth | JSX | الملف غير محوَّل |
| components/PasswordRecoverySheet.tsx | 109 | تأكيد كلمة المرور الجديدة | auth | JSX | الملف غير محوَّل |
| components/PasswordRecoverySheet.tsx | 127 | إلغاء | auth | JSX | الملف غير محوَّل |
| components/PasswordRecoverySheet.tsx | 134 | جارٍ الحفظ... | auth | literal عربي | الملف غير محوَّل |
| components/PasswordRecoverySheet.tsx | 134 | حفظ كلمة المرور | auth | literal عربي | الملف غير محوَّل |
| components/PostAudioBadge.tsx | 31 | الصوت الأصلي | common | literal عربي | الملف غير محوَّل |
| components/PostAudioBadge.tsx | 62 | شريط الصوت | common | سمة JSX | الملف غير محوَّل |
| components/PostAudioBadge.tsx | 83 | استخدام الصوت ${…} | common | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/PostAudioBadge.tsx | 87 | ♪ استخدام | common | JSX | الملف غير محوَّل |
| components/PostCard.tsx | 118 | صورة المنشور ${…} | common | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/PostCard.tsx | 130 | الصوت الأصلي - ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| components/PostCard.tsx | 130 | المستخدم | common | literal عربي | الملف غير محوَّل |
| components/PostCard.tsx | 153 | إلغاء الإعجاب | common | literal عربي | الملف غير محوَّل |
| components/PostCard.tsx | 153 | إعجاب | common | literal عربي | الملف غير محوَّل |
| components/PostCard.tsx | 169 | عرض قائمة الإعجابات | common | سمة JSX | الملف غير محوَّل |
| components/PostHeaderIdentity.tsx | 51 | } و ${ | common | literal عربي | الملف غير محوَّل |
| components/PostHeaderIdentity.tsx | 56 | عرض جميع الأشخاص المشار إليهم | common | سمة JSX | الملف غير محوَّل |
| components/PostHeaderIdentity.tsx | 141 | الأشخاص المشار إليهم في المنشور | common | سمة JSX | الملف غير محوَّل |
| components/PostHeaderIdentity.tsx | 148 | الأشخاص المشار إليهم | common | JSX | الملف غير محوَّل |
| components/PostHeaderIdentity.tsx | 151 | إغلاق | common | سمة JSX | الملف غير محوَّل |
| components/PostImagePreview.tsx | 8 | تعذّر تحميل الصورة | common | literal عربي | الملف غير محوَّل |
| components/PostImagePreview.tsx | 10 | جارٍ تحميل الصورة | common | literal عربي | الملف غير محوَّل |
| components/PostImagePreview.tsx | 12 | اضغط لإعادة المحاولة. | common | literal عربي | الملف غير محوَّل |
| components/PostImagePreview.tsx | 104 | ${…}. ${…} | common | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/PostImagePreview.tsx | 105 | ${…}. ${…} | common | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/PostImagePreview.tsx | 198 | معاينة الصورة | common | سمة JSX | الملف غير محوَّل |
| components/PostImagePreview.tsx | 208 | إغلاق معاينة الصورة | common | سمة JSX | الملف غير محوَّل |
| components/PostMetadataChips.tsx | 70 | إزالة ${…} | common | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/PostMetadataChips.tsx | 70 | الموقع | common | literal عربي | الملف غير محوَّل |
| components/PostMetadataChips.tsx | 70 | الرابط | common | literal عربي | الملف غير محوَّل |
| components/PostMetadataChips.tsx | 70 | الإشارة | common | literal عربي | الملف غير محوَّل |
| components/PostOptionsSheet.tsx | 78 | خيارات المنشور | common | سمة JSX | الملف غير محوَّل |
| components/PostOptionsSheet.tsx | 98 | خيارات المنشور | common | JSX | الملف غير محوَّل |
| components/PostOptionsSheet.tsx | 115 | تعديل المنشور | common | JSX | الملف غير محوَّل |
| components/PostOptionsSheet.tsx | 127 | تعديل الخصوصية | common | JSX | الملف غير محوَّل |
| components/PostOptionsSheet.tsx | 141 | تعزيز المنشور | common | JSX | الملف غير محوَّل |
| components/PostOptionsSheet.tsx | 142 | اجعل إبداعك يتصدر واجهة الجميع الآن | common | JSX | الملف غير محوَّل |
| components/PostOptionsSheet.tsx | 144 | ترويج | common | JSX | الملف غير محوَّل |
| components/PostOptionsSheet.tsx | 158 | حذف المنشور | common | JSX | الملف غير محوَّل |
| components/PostOptionsSheet.tsx | 173 | إبلاغ عن المنشور | common | JSX | الملف غير محوَّل |
| components/PostOptionsSheet.tsx | 184 | إلغاء مهتم | common | literal عربي | الملف غير محوَّل |
| components/PostOptionsSheet.tsx | 184 | مهتم | common | literal عربي | الملف غير محوَّل |
| components/PostOptionsSheet.tsx | 195 | إلغاء غير مهتم | common | literal عربي | الملف غير محوَّل |
| components/PostOptionsSheet.tsx | 195 | غير مهتم | common | literal عربي | الملف غير محوَّل |
| components/PostOptionsSheet.tsx | 208 | حذف* | common | JSX | الملف غير محوَّل |
| components/PostPrivacySheet.tsx | 84 | قاعدة البيانات غير مهيأة. | common | toast/alert | الملف غير محوَّل |
| components/PostPrivacySheet.tsx | 110 | تعذر حفظ الخصوصية. تأكد من تطبيق ترحيل خصوصية المنشورات في Supabase. | common | toast/alert | الملف غير محوَّل |
| components/PostPrivacySheet.tsx | 115 | تم حفظ إعدادات الخصوصية | common | toast/alert | الملف غير محوَّل |
| components/PostPrivacySheet.tsx | 143 | تعديل الخصوصية | common | JSX | الملف غير محوَّل |
| components/PostPrivacySheet.tsx | 144 | إغلاق تعديل الخصوصية | common | سمة JSX | الملف غير محوَّل |
| components/PostPrivacySheet.tsx | 154 | إخفاء الإعجابات | common | سمة JSX | الملف غير محوَّل |
| components/PostPrivacySheet.tsx | 160 | إخفاء التعليقات | common | سمة JSX | الملف غير محوَّل |
| components/PostPrivacySheet.tsx | 164 | من يمكنه التعليق؟ | common | JSX | الملف غير محوَّل |
| components/PostPrivacySheet.tsx | 165 | من يمكنه التعليق؟ | common | سمة JSX | الملف غير محوَّل |
| components/PostPrivacySheet.tsx | 167 | الجميع | common | literal عربي | الملف غير محوَّل |
| components/PostPrivacySheet.tsx | 168 | المتابعون | common | literal عربي | الملف غير محوَّل |
| components/PostPrivacySheet.tsx | 169 | أشخاص محددون | common | literal عربي | الملف غير محوَّل |
| components/PostPrivacySheet.tsx | 196 | إلغاء | common | JSX | الملف غير محوَّل |
| components/PostPrivacySheet.tsx | 199 | جارٍ الحفظ… | common | literal عربي | الملف غير محوَّل |
| components/PostPrivacySheet.tsx | 199 | حفظ الإعدادات | common | literal عربي | الملف غير محوَّل |
| components/PostVideoPreview.tsx | 409 | الفيديو وعناصر التحكم | common | literal عربي | الملف غير محوَّل |
| components/PostVideoPreview.tsx | 544 | تشغيل الصوت | common | literal عربي | الملف غير محوَّل |
| components/PostVideoPreview.tsx | 544 | كتم الصوت | common | literal عربي | الملف غير محوَّل |
| components/PostVideoPreview.tsx | 559 | شريط تقدم الفيديو | common | سمة JSX | الملف غير محوَّل |
| components/PostVideoPreview.tsx | 574 | تقدم الفيديو | common | سمة JSX | الملف غير محوَّل |
| components/ProfileFeedViewer.tsx | 68 | تغذية منشورات الملف الشخصي | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileFeedViewer.tsx | 70 | المنشورات | profile | JSX | الملف غير محوَّل |
| components/ProfileFeedViewer.tsx | 74 | إغلاق عرض المنشورات | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 133 | معاينة القصة | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 138 | قصة نصية | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 402 | تعذر تحميل أرشيف القصص. | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 466 | اختر صورة أو مقطع فيديو صالحاً. | profile | toast/alert | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 514 | اتصال قاعدة البيانات غير متاح. | profile | toast/alert | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 541 | أبرز القصص | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 557 | أُضيفت القصة إلى ${…}. | profile | ديناميكي (template) | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 557 | أُنشئت المجموعة وأُضيفت إليها القصة. | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 571 | هذه القصة موجودة بالفعل في أبرز القصص. | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 572 | تعذر حفظ القصة في أبرز القصص. حاول مرة أخرى. | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 583 | اتصال قاعدة البيانات غير متاح. | profile | toast/alert | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 587 | هذه القصة موجودة بالفعل في أبرز القصص. | profile | toast/alert | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 595 | أبرز القصص | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 610 | أُضيفت القصة إلى ${…}. | profile | ديناميكي (template) | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 610 | أُنشئت المجموعة وأُضيفت إليها القصة. | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 618 | هذه القصة موجودة بالفعل في أبرز القصص. | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 619 | تعذر حفظ القصة في أبرز القصص. حاول مرة أخرى. | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 634 | إنشاء أبرز القصص | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 636 | إلغاء | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 637 | مصدر أبرز القصص | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 639 | الأرشيف | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 642 | الاستوديو | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 656 | معاينة القصة المختارة | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 657 | ستظل هذه القصة مقتصرة على الأصدقاء المقرّبين. | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 658 | وصف القصة | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 659 | أضف وصفاً اختيارياً... | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 666 | تعذر تحميل الأرشيف: | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 671 | اختر قصة منتهية لمعاينتها ثم أضفها إلى مجموعة. | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 681 | معاينة القصة ${…} | profile | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 681 | المحفوظة | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 683 | مضافة | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 683 | قصة محفوظة | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 698 | اختيار صورة أو فيديو | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 705 | معاينة الوسيط المختار | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 707 | إزالة الوسيط المختار | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 713 | اختيار ملف آخر | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 720 | وصف القصة (اختياري) | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 721 | اكتب وصفاً قصيراً... | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 724 | اختيار صورة أو فيديو لإضافته إلى أبرز القصص | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 732 | تم | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 742 | اختر مجموعة للقصة | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 743 | أضفها إلى مجموعة حالية أو أنشئ مجموعة جديدة. | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 745 | العودة لاختيار القصة | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 753 | اسم المجموعة الجديدة | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 754 | اكتب عنواناً يظهر أسفل الدائرة | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 755 | وصف القصة هو العنوان الافتراضي للمجموعة الجديدة. | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 762 | إنشاء مجموعة جديدة | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 767 | إضافة إلى مجموعة ${…} | profile | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 778 | جارٍ حفظ القصة في المجموعة... | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 783 | معاينة القصة | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 816 | قصة محفوظة | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 822 | قصة نصية | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 834 | محمد | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 839 | محمد | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 848 | قصة محفوظة | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 852 | إغلاق الستوري | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 861 | مضافة بالفعل إلى أبرز القصص | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 861 | إضافة إلى أبرز القصص | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 865 | أبرز القصص | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 876 | اختيار مجموعة لأبرز القصص | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 880 | أبرز القصص | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 881 | أضف القصة إلى مجموعة أو أنشئ مجموعة جديدة | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 883 | إغلاق اختيار المجموعة | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 888 | إنشاء مجموعة جديدة | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 893 | إضافة القصة إلى مجموعة ${…} | profile | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 904 | جارٍ إضافة القصة إلى المجموعة... | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 912 | إلغاء | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 913 | مجموعة جديدة | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 914 | حفظ | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 917 | العنوان | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 918 | العنوان | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 919 | جارٍ حفظ المجموعة... | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1172 | اختر ملف صورة صالحاً. | profile | toast/alert | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1182 | اكتب عنواناً للمجموعة أولاً. | profile | toast/alert | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1186 | اتصال قاعدة البيانات غير متاح. | profile | toast/alert | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1216 | تم تحديث المجموعة. | profile | toast/alert | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1235 | تعذر حفظ تغييرات المجموعة. حاول مرة أخرى. | profile | toast/alert | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1244 | اتصال قاعدة البيانات غير متاح. | profile | toast/alert | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1260 | تم حذف مجموعة أبرز القصص. | profile | toast/alert | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1268 | تعذر حذف المجموعة. حاول مرة أخرى. | profile | toast/alert | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1277 | اتصال قاعدة البيانات غير متاح. | profile | toast/alert | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1294 | تم حذف القصة والمجموعة لأنها كانت تحتوي على القصة فقط. | profile | toast/alert | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1307 | تم حذف القصة من المجموعة. | profile | toast/alert | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1310 | تعذر حذف القصة. حاول مرة أخرى. | profile | toast/alert | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1534 | أعجب بأبرز قصصك | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1541 | تعذر حفظ الإعجاب. حاول مرة أخرى. | profile | toast/alert | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1569 | لم نتأكد من إرسال الرد. تحقق من المحادثة قبل إعادة المحاولة. | profile | toast/alert | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1576 | تم إرسال الرد، لكن تعذر حفظ معاينة الستوري معه. | profile | toast/alert | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1578 | تم إرسال الرد في الرسائل الخاصة | profile | toast/alert | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1582 | تعذر إرسال الرد. تحقق من الاتصال وحاول مرة أخرى. | profile | toast/alert | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1595 | أبرز القصص: ${…} | profile | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1737 | قصة نصية | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1750 | محمد | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1755 | محمد | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1763 | قصة محفوظة | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1768 | خيارات المجموعة | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1772 | إغلاق أبرز القصص | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1780 | القصة التالية | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1781 | القصة السابقة | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1791 | رد على أبرز القصص... | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1791 | سجّل الدخول لإرسال رد | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1792 | اكتب رداً على أبرز القصص | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1808 | إرسال الرد | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1813 | إلغاء الإعجاب بأبرز القصص | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1813 | الإعجاب بأبرز القصص | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1826 | خيارات إدارة أبرز القصص | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1831 | تعديل | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1836 | حذف | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1839 | إلغاء | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1847 | إلغاء | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1848 | تعديل المجموعة | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1849 | جارٍ الحفظ... | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1849 | حفظ | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1854 | اختيار صورة غلاف للمجموعة | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1857 | معاينة غلاف المجموعة | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1859 | غلاف المجموعة الحالي | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1866 | صورة غلاف المجموعة | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1867 | اختيار صورة غلاف للمجموعة | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1870 | عنوان المجموعة | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1871 | اكتب عنوان المجموعة | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1891 | اختيار ما تريد حذفه | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1893 | ما الذي تريد حذفه؟ | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1897 | حذف المجموعة كاملة | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1902 | حذف القصة الحالية فقط | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1906 | إلغاء | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1914 | حذف القصة؟ | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1914 | حذف المجموعة؟ | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1918 | سيتم حذف القصة الحالية. لأنها آخر قصة، ستُحذف مجموعة «${…}» الفارغة أيضاً. | profile | ديناميكي (template) | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1918 | }» الفارغة أيضاً.` | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1919 | سيتم حذف القصة الحالية فقط من مجموعة «${…}»، وستبقى بقية القصص. | profile | ديناميكي (template) | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1919 | }»، وستبقى بقية القصص.` | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1920 | سيتم حذف مجموعة «${…}» وجميع قصصها نهائياً من ملفك الشخصي. | profile | ديناميكي (template) | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1920 | }» وجميع قصصها نهائياً من ملفك الشخصي.` | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1923 | إلغاء | profile | JSX | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1924 | جارٍ الحذف... | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1924 | حذف القصة | profile | literal عربي | الملف غير محوَّل |
| components/ProfileHighlightsManager.tsx | 1924 | حذف المجموعة | profile | literal عربي | الملف غير محوَّل |
| components/ProfileReelsPlayer.tsx | 199 | مشغل ريلز الملف الشخصي | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileReelsPlayer.tsx | 222 | إغلاق | profile | JSX | الملف غير محوَّل |
| components/ProfileRoseBadge.tsx | 232 | وسام الوردة | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileRoseBadge.tsx | 245 | وسام الوردة | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileRoseBadge.tsx | 246 | اضغط مطوّلاً لتعديل موضع الوردة | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileRoseBadge.tsx | 702 | وسام الوردة | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileRoseBadge.tsx | 705 | اضغط مطوّلاً للتعديل، ثم اسحب أو كبّر بإصبعين أو دوّر من المقبض | profile | literal عربي | الملف غير محوَّل |
| components/ProfileRoseBadge.tsx | 722 | تكبير وتدوير الوردة | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileRoseBadge.tsx | 739 | حذف الموضع | profile | JSX | الملف غير محوَّل |
| components/ProfileRoseBadge.tsx | 747 | إعادة ضبط | profile | JSX | الملف غير محوَّل |
| components/ProfileRoseBadge.tsx | 754 | وضع تعديل الوردة: اسحب لتغيير الموضع، وبإصبعين للتكبير والتدوير، ومن المقبض لتكبير وتدوير دقيقين، وانقر الوردة لإظهار الإطار أو إخفائه، واضغط خارجها للحفظ. | profile | JSX | الملف غير محوَّل |
| components/ProfileStoryArchiveView.tsx | 51 | اتصال قاعدة البيانات غير متاح. | profile | literal عربي | الملف غير محوَّل |
| components/ProfileStoryArchiveView.tsx | 116 | يعرض الأرشيف أول 5000 قصة منتهية؛ هناك قصص أقدم لم تُعرض. | profile | literal عربي | الملف غير محوَّل |
| components/ProfileStoryArchiveView.tsx | 134 | دالة أرشيف القصص غير موجودة في قاعدة البيانات. طبّق ترحيل aani_get_my_story_archive ثم أعد المحاولة. | profile | literal عربي | الملف غير محوَّل |
| components/ProfileStoryArchiveView.tsx | 136 | انتهت الجلسة قبل تحميل الأرشيف. سجّل الدخول ثم أعد المحاولة. | profile | literal عربي | الملف غير محوَّل |
| components/ProfileStoryArchiveView.tsx | 139 | تعذر تحميل أرشيف القصص. | profile | literal عربي | الملف غير محوَّل |
| components/ProfileStoryArchiveView.tsx | 210 | هل أنت متأكد من رغبتك في حذف هذه الستوري؟ | profile | literal عربي | الملف غير محوَّل |
| components/ProfileStoryArchiveView.tsx | 228 | تم حذف الستوري. | profile | toast/alert | الملف غير محوَّل |
| components/ProfileStoryArchiveView.tsx | 231 | تعذر حذف الستوري. حاول مرة أخرى. | profile | toast/alert | الملف غير محوَّل |
| components/ProfileStoryArchiveView.tsx | 252 | تعذر تحميل مجموعات أبرز القصص. يمكنك المحاولة مجدداً. | profile | toast/alert | الملف غير محوَّل |
| components/ProfileStoryArchiveView.tsx | 264 | أبرز القصص | profile | literal عربي | الملف غير محوَّل |
| components/ProfileStoryArchiveView.tsx | 280 | تمت إضافة القصة إلى أبرز القصص. | profile | toast/alert | الملف غير محوَّل |
| components/ProfileStoryArchiveView.tsx | 285 | هذه القصة موجودة بالفعل في هذه المجموعة. | profile | literal عربي | الملف غير محوَّل |
| components/ProfileStoryArchiveView.tsx | 286 | تعذر إضافة القصة إلى أبرز القصص. حاول مرة أخرى. | profile | literal عربي | الملف غير محوَّل |
| components/ProfileStoryArchiveView.tsx | 308 | إعادة المحاولة | profile | JSX | الملف غير محوَّل |
| components/ProfileStoryArchiveView.tsx | 320 | فتح القصة المؤرشفة بتاريخ ${…} | profile | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/ProfileStoryArchiveView.tsx | 330 | قصة نصية | profile | literal عربي | الملف غير محوَّل |
| components/ProfileStoryArchiveView.tsx | 343 | عرض قصة مؤرشفة | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileStoryArchiveView.tsx | 383 | إضافة إلى أبرز القصص | profile | JSX | الملف غير محوَّل |
| components/ProfileStoryArchiveView.tsx | 386 | إضافة إلى القصة | profile | JSX | الملف غير محوَّل |
| components/ProfileStoryArchiveView.tsx | 392 | اختيار مجموعة أبرز القصص | profile | سمة JSX | الملف غير محوَّل |
| components/ProfileStoryArchiveView.tsx | 396 | إضافة إلى أبرز القصص | profile | JSX | الملف غير محوَّل |
| components/ProfileStoryArchiveView.tsx | 397 | اختر مجموعة أو أنشئ مجموعة جديدة. | profile | JSX | الملف غير محوَّل |
| components/ProfileStoryArchiveView.tsx | 399 | إغلاق | profile | JSX | الملف غير محوَّل |
| components/ProfileStoryArchiveView.tsx | 412 | جارٍ الإضافة... | profile | literal عربي | الملف غير محوَّل |
| components/ProfileStoryArchiveView.tsx | 412 | إنشاء مجموعة «أبرز القصص» | profile | literal عربي | الملف غير محوَّل |
| components/PublishErrorPanel.tsx | 99 | توقيع الرفع (خادمنا) | common | literal عربي | الملف غير محوَّل |
| components/PublishErrorPanel.tsx | 100 | ضغط/تجهيز | common | literal عربي | الملف غير محوَّل |
| components/PublishErrorPanel.tsx | 102 | قبل الرفع/الحفظ | common | literal عربي | الملف غير محوَّل |
| components/PublishErrorPanel.tsx | 140 | تفاصيل فشل النشر | common | سمة JSX | الملف غير محوَّل |
| components/PublishErrorPanel.tsx | 143 | تفاصيل فشل النشر | common | JSX | الملف غير محوَّل |
| components/PublishErrorPanel.tsx | 144 | إغلاق | common | سمة JSX | الملف غير محوَّل |
| components/PublishErrorPanel.tsx | 151 | آخر محاولات النشر الفاشلة في هذه الجلسة. النصوص المعروضة هنا وهذه اللوحة وزر النسخ تمر جميعها على حجب الأسرار قبل العرض. لا تُنسخ رموز جلسة ولا مفاتيح ولا توقيع | common | JSX | الملف غير محوَّل |
| components/PublishErrorPanel.tsx | 157 | نُسخ | common | literal عربي | الملف غير محوَّل |
| components/PublishErrorPanel.tsx | 157 | نسخ التقرير | common | literal عربي | الملف غير محوَّل |
| components/PublishErrorPanel.tsx | 164 | مسح السجل | common | JSX | الملف غير محوَّل |
| components/PublishErrorPanel.tsx | 169 | لا يوجد فشل نشر مسجل في هذه الجلسة. | common | JSX | الملف غير محوَّل |
| components/PublishErrorPanel.tsx | 191 | · التوقيع | common | JSX | الملف غير محوَّل |
| components/PublishErrorPanel.tsx | 191 | مفعّل | common | literal عربي | الملف غير محوَّل |
| components/PublishErrorPanel.tsx | 191 | غير مفعّل | common | literal عربي | الملف غير محوَّل |
| components/PublishErrorPanel.tsx | 192 | · انتهت المهلة | common | literal عربي | الملف غير محوَّل |
| components/PublishErrorPanel.tsx | 198 | رسالة الواجهة | common | literal عربي | الملف غير محوَّل |
| components/PublishErrorPanel.tsx | 220 | تفاصيل فشل النشر | common | سمة JSX | الملف غير محوَّل |
| components/PublishErrorPanel.tsx | 240 | تفاصيل فشل النشر ( | common | JSX | الملف غير محوَّل |
| components/PublishOptionsSheet.tsx | 18 | نص | common | literal عربي | الملف غير محوَّل |
| components/PublishOptionsSheet.tsx | 19 | صورة | common | literal عربي | الملف غير محوَّل |
| components/PublishOptionsSheet.tsx | 20 | فيديو | common | literal عربي | الملف غير محوَّل |
| components/PublishOptionsSheet.tsx | 21 | المزيد | common | literal عربي | الملف غير محوَّل |
| components/PublishOptionsSheet.tsx | 181 | إغلاق قائمة النشر | common | سمة JSX | الملف غير محوَّل |
| components/PublishOptionsSheet.tsx | 190 | ماذا تريد أن تنشر؟ | common | سمة JSX | الملف غير محوَّل |
| components/PublishOptionsSheet.tsx | 213 | اسحب للأسفل لإغلاق القائمة | common | سمة JSX | الملف غير محوَّل |
| components/PublishOptionsSheet.tsx | 218 | ماذا تريد أن تنشر؟ | common | JSX | الملف غير محوَّل |
| components/PushNotificationsControl.tsx | 72 | جارٍ تفعيل الإشعارات لهذا الجهاز… | common | literal عربي | الملف غير محوَّل |
| components/PushNotificationsControl.tsx | 91 | استقبل الرسائل والتفاعلات والمكالمات حتى عند إغلاق التطبيق. | common | literal عربي | الملف غير محوَّل |
| components/PushNotificationsControl.tsx | 101 | تثبيت آني لإشعارات iPhone | common | literal عربي | الملف غير محوَّل |
| components/PushNotificationsControl.tsx | 101 | إشعارات هذا الجهاز | common | literal عربي | الملف غير محوَّل |
| components/PushNotificationsControl.tsx | 111 | تفعيل | common | JSX | الملف غير محوَّل |
| components/PushNotificationsControl.tsx | 117 | ١. افتح آني في Safari على iPhone أو iPad. | common | JSX | الملف غير محوَّل |
| components/PushNotificationsControl.tsx | 118 | ٢. اضغط زر المشاركة (مربع مع سهم لأعلى). | common | JSX | الملف غير محوَّل |
| components/PushNotificationsControl.tsx | 119 | ٣. اختر «إضافة إلى الشاشة الرئيسية» ثم «إضافة». | common | JSX | الملف غير محوَّل |
| components/PushNotificationsControl.tsx | 120 | ٤. افتح آني من الشاشة الرئيسية وفعّل الإشعارات من هنا. | common | JSX | الملف غير محوَّل |
| components/SavedPostsView.tsx | 22 | الكل | common | literal عربي | الملف غير محوَّل |
| components/SavedPostsView.tsx | 23 | المنشورات | common | literal عربي | الملف غير محوَّل |
| components/SavedPostsView.tsx | 24 | الصور | common | literal عربي | الملف غير محوَّل |
| components/SavedPostsView.tsx | 25 | الريلز | common | literal عربي | الملف غير محوَّل |
| components/SavedPostsView.tsx | 50 | فتح منشور ${…} | common | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/SavedPostsView.tsx | 57 | منشور نصي | common | literal عربي | الملف غير محوَّل |
| components/SavedPostsView.tsx | 63 | صورة من منشور ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| components/SavedPostsView.tsx | 63 | صورة منشورة | common | literal عربي | الملف غير محوَّل |
| components/SavedPostsView.tsx | 89 | ريل محفوظ | common | literal عربي | الملف غير محوَّل |
| components/SavedPostsView.tsx | 89 | صورة محفوظة | common | literal عربي | الملف غير محوَّل |
| components/SavedPostsView.tsx | 138 | تصنيفات العناصر المحفوظة | common | سمة JSX | الملف غير محوَّل |
| components/SavedPostsView.tsx | 169 | إعادة المحاولة | common | JSX | الملف غير محوَّل |
| components/SavedPostsView.tsx | 179 | شبكة العناصر المحفوظة | common | سمة JSX | الملف غير محوَّل |
| components/SavedPostsView.tsx | 196 | عرض المنشور المحفوظ | common | سمة JSX | الملف غير محوَّل |
| components/SavedPostsView.tsx | 202 | المنشور المحفوظ | common | JSX | الملف غير محوَّل |
| components/SavedPostsView.tsx | 207 | إغلاق المنشور | common | سمة JSX | الملف غير محوَّل |
| components/SharedPostPreview.tsx | 149 | منشور على آني | common | literal عربي | الملف غير محوَّل |
| components/SharedPostPreview.tsx | 153 | تم نسخ رابط المنشور | common | toast/alert | الملف غير محوَّل |
| components/SharedPostPreview.tsx | 171 | معاينة ريل مشترك | common | literal عربي | الملف غير محوَّل |
| components/SharedPostPreview.tsx | 171 | معاينة منشور مصور | common | literal عربي | الملف غير محوَّل |
| components/SharedPostPreview.tsx | 171 | معاينة منشور نصي | common | literal عربي | الملف غير محوَّل |
| components/SharedPostPreview.tsx | 179 | معاينة منشور مشترك | common | سمة JSX | الملف غير محوَّل |
| components/SharedPostPreview.tsx | 181 | منشور نصي على آني | common | literal عربي | الملف غير محوَّل |
| components/SharedPostPreview.tsx | 186 | ريل | common | literal عربي | الملف غير محوَّل |
| components/SharedPostPreview.tsx | 186 | منشور | common | literal عربي | الملف غير محوَّل |
| components/SharedPostPreview.tsx | 186 | نص | common | literal عربي | الملف غير محوَّل |
| components/SharedPostPreview.tsx | 210 | منشور على آني | common | literal عربي | الملف غير محوَّل |
| components/SharedPostPreview.tsx | 215 | منشور على آني | common | literal عربي | الملف غير محوَّل |
| components/SharedPostPreview.tsx | 231 | هذا المنشور لم يعد متاحاً. | common | JSX | الملف غير محوَّل |
| components/SharedPostPreview.tsx | 237 | فيديو من المشاركة | common | سمة JSX | الملف غير محوَّل |
| components/SharedPostPreview.tsx | 239 | صورة من المشاركة | common | سمة JSX | الملف غير محوَّل |
| components/SharedPostPreview.tsx | 247 | منشور نصي على آني | common | JSX | الملف غير محوَّل |
| components/SharedPostPreview.tsx | 310 | منشور على آني | common | literal عربي | الملف غير محوَّل |
| components/SharedPostPreview.tsx | 317 | آني | common | JSX | الملف غير محوَّل |
| components/SharedPostPreview.tsx | 341 | إلغاء الكتم | common | literal عربي | الملف غير محوَّل |
| components/SharedPostPreview.tsx | 341 | كتم الصوت | common | literal عربي | الملف غير محوَّل |
| components/SharedPostPreview.tsx | 372 | هذا المنشور لم يعد متاحاً. | common | JSX | الملف غير محوَّل |
| components/SharedPostPreview.tsx | 384 | مشاركة المنشور | common | سمة JSX | الملف غير محوَّل |
| components/SignedMedia.tsx | 157 | ${…}. اضغط لإعادة المحاولة. | common | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/SignedMedia.tsx | 157 | }. اضغط لإعادة المحاولة.` | common | literal عربي | الملف غير محوَّل |
| components/SignedMedia.tsx | 218 | ${…}. ${…} | common | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/SignedMedia.tsx | 219 | ${…}. ${…} | common | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/Skeletons.tsx | 34 | جارٍ تحميل المنشورات | common | سمة JSX | الملف غير محوَّل |
| components/Skeletons.tsx | 68 | جارٍ تحميل الملف الشخصي | common | سمة JSX | الملف غير محوَّل |
| components/Skeletons.tsx | 112 | جارٍ تحميل الريلز | common | سمة JSX | الملف غير محوَّل |
| components/Skeletons.tsx | 206 | جارٍ تحميل التعليقات | common | سمة JSX | الملف غير محوَّل |
| components/Skeletons.tsx | 224 | جارٍ تحميل المحادثات | common | سمة JSX | الملف غير محوَّل |
| components/Skeletons.tsx | 244 | جارٍ تحميل الإشعارات | common | سمة JSX | الملف غير محوَّل |
| components/Skeletons.tsx | 276 | جارٍ تحميل القائمة | common | سمة JSX | الملف غير محوَّل |
| components/Skeletons.tsx | 294 | جارٍ تحميل الشبكة | common | سمة JSX | الملف غير محوَّل |
| components/Skeletons.tsx | 305 | جارٍ تحميل المكتبة | common | سمة JSX | الملف غير محوَّل |
| components/SoundDetailSheet.tsx | 228 | تفاصيل الصوت | common | سمة JSX | الملف غير محوَّل |
| components/SoundDetailSheet.tsx | 235 | رجوع | common | سمة JSX | الملف غير محوَّل |
| components/SoundDetailSheet.tsx | 240 | الصوت | common | JSX | الملف غير محوَّل |
| components/SoundDetailSheet.tsx | 250 | جارٍ تحميل الصوت | common | literal عربي | الملف غير محوَّل |
| components/SoundDetailSheet.tsx | 250 | إيقاف المعاينة | common | literal عربي | الملف غير محوَّل |
| components/SoundDetailSheet.tsx | 250 | تشغيل المعاينة | common | literal عربي | الملف غير محوَّل |
| components/SoundDetailSheet.tsx | 274 | استخدام هذا الصوت | common | JSX | الملف غير محوَّل |
| components/SoundDetailSheet.tsx | 280 | الفيديوهات | common | JSX | الملف غير محوَّل |
| components/SoundDetailSheet.tsx | 311 | تعذر تحميل فيديوهات الصوت. حاول مرة أخرى. | common | JSX | الملف غير محوَّل |
| components/SoundPickerSheet.tsx | 393 | مكتبة الأصوات | common | سمة JSX | الملف غير محوَّل |
| components/SoundPickerSheet.tsx | 409 | رجوع للقائمة | common | سمة JSX | الملف غير محوَّل |
| components/SoundPickerSheet.tsx | 414 | اقتصاص الصوت | common | JSX | الملف غير محوَّل |
| components/SoundPickerSheet.tsx | 418 | إغلاق | common | سمة JSX | الملف غير محوَّل |
| components/SoundPickerSheet.tsx | 427 | مستخدم | common | literal عربي | الملف غير محوَّل |
| components/SoundPickerSheet.tsx | 443 | جارٍ تحميل المعاينة | common | literal عربي | الملف غير محوَّل |
| components/SoundPickerSheet.tsx | 443 | إيقاف معاينة الجزء المختار | common | literal عربي | الملف غير محوَّل |
| components/SoundPickerSheet.tsx | 443 | معاينة الجزء المختار | common | literal عربي | الملف غير محوَّل |
| components/SoundPickerSheet.tsx | 452 | المدة | common | JSX | الملف غير محوَّل |
| components/SoundPickerSheet.tsx | 490 | مقبض زمن البداية sound_trim_start | common | literal عربي | الملف غير محوَّل |
| components/SoundPickerSheet.tsx | 490 | مقبض زمن النهاية sound_trim_end | common | literal عربي | الملف غير محوَّل |
| components/SoundPickerSheet.tsx | 518 | اسحب المقبضين لتحديد الجزء — الحد الأقصى | common | JSX | الملف غير محوَّل |
| components/SoundPickerSheet.tsx | 518 | ثانية، والجميع سيسمع نفس الجزء بعد النشر. | common | JSX | الملف غير محوَّل |
| components/SoundPickerSheet.tsx | 529 | استخدام هذا الجزء | common | JSX | الملف غير محوَّل |
| components/SoundPickerSheet.tsx | 536 | استخدام الصوت كاملاً | common | JSX | الملف غير محوَّل |
| components/SoundPickerSheet.tsx | 574 | رجوع | common | سمة JSX | الملف غير محوَّل |
| components/SoundPickerSheet.tsx | 579 | مكتبة الأصوات | common | JSX | الملف غير محوَّل |
| components/SoundPickerSheet.tsx | 583 | إغلاق مكتبة الأصوات | common | سمة JSX | الملف غير محوَّل |
| components/SoundPickerSheet.tsx | 597 | ابحث باسم الصوت أو اسم صاحبه | common | سمة JSX | الملف غير محوَّل |
| components/SoundPickerSheet.tsx | 606 | تعذر تحميل مكتبة الأصوات. تأكد من تطبيق ترحيل الأصوات ثم أعد المحاولة. | common | JSX | الملف غير محوَّل |
| components/SoundPickerSheet.tsx | 612 | لا نتائج مطابقة لبحثك. | common | literal عربي | الملف غير محوَّل |
| components/SoundPickerSheet.tsx | 612 | لا أصوات بعد — تنشر الأصوات تلقائياً من فيديوهات المستخدمين. | common | literal عربي | الملف غير محوَّل |
| components/SoundPickerSheet.tsx | 636 | جارٍ تحميل الصوت | common | literal عربي | الملف غير محوَّل |
| components/SoundPickerSheet.tsx | 636 | اضغط للتشغيل | common | literal عربي | الملف غير محوَّل |
| components/SoundPickerSheet.tsx | 636 | إيقاف المعاينة | common | literal عربي | الملف غير محوَّل |
| components/SoundPickerSheet.tsx | 636 | تشغيل المعاينة | common | literal عربي | الملف غير محوَّل |
| components/SoundPickerSheet.tsx | 648 | مستخدم | common | literal عربي | الملف غير محوَّل |
| components/SoundPickerSheet.tsx | 660 | اضغط لسماع الصوت | common | JSX | الملف غير محوَّل |
| components/SoundPickerSheet.tsx | 670 | استخدام | common | JSX | الملف غير محوَّل |
| components/StickerStudio.tsx | 66 | تعذر تجهيز الصورة للتحرير. | common | toast/alert | الملف غير محوَّل |
| components/StickerStudio.tsx | 84 | تعذر فتح الصورة المحددة. | common | toast/alert | الملف غير محوَّل |
| components/StickerStudio.tsx | 163 | ارسم خطاً مغلقاً حول العنصر أولاً. | common | toast/alert | الملف غير محوَّل |
| components/StickerStudio.tsx | 235 | لم يتم العثور على خلفية متصلة بحواف الصورة. جرّب القص الحر أو ارفع الحساسية. | common | toast/alert | الملف غير محوَّل |
| components/StickerStudio.tsx | 255 | هذا المتصفح لا يدعم تصدير WebP. اختر PNG. | common | literal عربي | الملف غير محوَّل |
| components/StickerStudio.tsx | 255 | تعذر إنشاء ملف PNG شفاف. | common | literal عربي | الملف غير محوَّل |
| components/StickerStudio.tsx | 259 | تعذر حفظ الملصق. | common | literal عربي | الملف غير محوَّل |
| components/StickerStudio.tsx | 273 | استوديو إنشاء الملصقات | common | سمة JSX | الملف غير محوَّل |
| components/StickerStudio.tsx | 278 | العودة إلى الملصقات | common | سمة JSX | الملف غير محوَّل |
| components/StickerStudio.tsx | 279 | استوديو الملصقات | common | JSX | الملف غير محوَّل |
| components/StickerStudio.tsx | 279 | قص العنصر واحفظه كصورة شفافة | common | JSX | الملف غير محوَّل |
| components/StickerStudio.tsx | 280 | إغلاق الاستوديو | common | سمة JSX | الملف غير محوَّل |
| components/StickerStudio.tsx | 283 | ارسم حول العنصر لقصّه بحرية، أو جرّب إزالة لون الخلفية المتصل بالحواف تلقائيًا. | common | JSX | الملف غير محوَّل |
| components/StickerStudio.tsx | 285 | جارٍ تجهيز الصورة... | common | JSX | الملف غير محوَّل |
| components/StickerStudio.tsx | 288 | معاينة الصورة. اسحب حول العنصر لرسم حدود الملصق | common | سمة JSX | الملف غير محوَّل |
| components/StickerStudio.tsx | 294 | خلفية شفافة | common | JSX | الملف غير محوَّل |
| components/StickerStudio.tsx | 297 | قص تلقائي | common | JSX | الملف غير محوَّل |
| components/StickerStudio.tsx | 298 | قصّ التحديد الحر | common | JSX | الملف غير محوَّل |
| components/StickerStudio.tsx | 299 | مسح التحديد | common | JSX | الملف غير محوَّل |
| components/StickerStudio.tsx | 302 | حساسية إزالة الخلفية | common | JSX | الملف غير محوَّل |
| components/StickerStudio.tsx | 306 | القص التلقائي يعمل على الألوان المتصلة بالخلفية؛ استخدم التحديد الحر للأطراف المعقدة، ويمكنك مسح الاختيار وإعادة المحاولة. | common | JSX | الملف غير محوَّل |
| components/StickerStudio.tsx | 309 | صيغة صورة الملصق | common | سمة JSX | الملف غير محوَّل |
| components/StickerStudio.tsx | 313 | إلغاء | common | JSX | الملف غير محوَّل |
| components/StickerStudio.tsx | 316 | حفظ الملصق | common | JSX | الملف غير محوَّل |
| components/StoryComposerSheet.tsx | 27 | الكل | stories | literal عربي | الملف غير محوَّل |
| components/StoryComposerSheet.tsx | 28 | الصور | stories | literal عربي | الملف غير محوَّل |
| components/StoryComposerSheet.tsx | 29 | الفيديوهات | stories | literal عربي | الملف غير محوَّل |
| components/StoryComposerSheet.tsx | 131 | إضافة إلى قصة | stories | سمة JSX | الملف غير محوَّل |
| components/StoryComposerSheet.tsx | 141 | إغلاق | stories | سمة JSX | الملف غير محوَّل |
| components/StoryComposerSheet.tsx | 146 | إضافة إلى قصة | stories | JSX | الملف غير محوَّل |
| components/StoryComposerSheet.tsx | 164 | الأرشيف | stories | JSX | الملف غير محوَّل |
| components/StoryComposerSheet.tsx | 172 | النص | stories | JSX | الملف غير محوَّل |
| components/StoryComposerSheet.tsx | 205 | فتح القصة في العارض | stories | سمة JSX | الملف غير محوَّل |
| components/StoryComposerSheet.tsx | 266 | فتح القصة | stories | JSX | الملف غير محوَّل |
| components/StoryComposerSheet.tsx | 371 | إضافة إلى قصة | stories | JSX | الملف غير محوَّل |
| components/StoryCreationEditor.tsx | 254 | معاينة القصة | stories | سمة JSX | الملف غير محوَّل |
| components/StoryCreationEditor.tsx | 396 | لوحة الرسم على الستوري | stories | سمة JSX | الملف غير محوَّل |
| components/StoryCreationEditor.tsx | 412 | اختر وسيطاً من الاستوديو لعرضه هنا | stories | JSX | الملف غير محوَّل |
| components/StoryCreationEditor.tsx | 425 | حذف | stories | JSX | الملف غير محوَّل |
| components/StoryCreationEditor.tsx | 440 | إغلاق معاينة القصة | stories | سمة JSX | الملف غير محوَّل |
| components/StoryCreationEditor.tsx | 471 | من قصة | stories | JSX | الملف غير محوَّل |
| components/StoryCreationEditor.tsx | 493 | معاينة القصة | stories | JSX | الملف غير محوَّل |
| components/StoryCreationEditor.tsx | 575 | جارٍ النشر... | stories | literal عربي | الملف غير محوَّل |
| components/StoryCreationEditor.tsx | 575 | قصتك | stories | literal عربي | الملف غير محوَّل |
| components/StoryCreationEditor.tsx | 584 | الأصدقاء المقربون | stories | JSX | الملف غير محوَّل |
| components/StoryCropOverlay.tsx | 87 | تعذر قراءة الصورة من المصدر الخارجي (CORS). لا يمكن قصّها بأمان. | stories | literal عربي | الملف غير محوَّل |
| components/StoryCropOverlay.tsx | 88 | انتهت مهلة فك ترميز الصورة. | stories | literal عربي | الملف غير محوَّل |
| components/StoryCropOverlay.tsx | 108 | تعذر تحميل صورة الستوري من مصدرها الخارجي (CORS). أعد المحاولة أو استخدم صورة محلية. | stories | literal عربي | الملف غير محوَّل |
| components/StoryCropOverlay.tsx | 109 | تعذر فك ترميز الصورة لقصّها. | stories | literal عربي | الملف غير محوَّل |
| components/StoryCropOverlay.tsx | 356 | تعذر قص الصورة. حاول مرة أخرى. | stories | literal عربي | الملف غير محوَّل |
| components/StoryCropOverlay.tsx | 363 | تغيير حجم إطار القص من الزاوية العلوية اليسرى | stories | literal عربي | الملف غير محوَّل |
| components/StoryCropOverlay.tsx | 364 | تغيير حجم إطار القص من الزاوية العلوية اليمنى | stories | literal عربي | الملف غير محوَّل |
| components/StoryCropOverlay.tsx | 365 | تغيير حجم إطار القص من الزاوية السفلية اليسرى | stories | literal عربي | الملف غير محوَّل |
| components/StoryCropOverlay.tsx | 366 | تغيير حجم إطار القص من الزاوية السفلية اليمنى | stories | literal عربي | الملف غير محوَّل |
| components/StoryCropOverlay.tsx | 375 | قص الوسيط | stories | سمة JSX | الملف غير محوَّل |
| components/StoryCropOverlay.tsx | 442 | إلغاء القص | stories | سمة JSX | الملف غير محوَّل |
| components/StoryCropOverlay.tsx | 447 | قص الوسيط | stories | literal عربي | الملف غير محوَّل |
| components/StoryCropOverlay.tsx | 447 | قص الصورة | stories | literal عربي | الملف غير محوَّل |
| components/StoryCropOverlay.tsx | 457 | جارٍ القص... | stories | literal عربي | الملف غير محوَّل |
| components/StoryCropOverlay.tsx | 457 | تطبيق القص | stories | literal عربي | الملف غير محوَّل |
| components/StoryCropOverlay.tsx | 462 | اسحب الإطار للتحريك، واسحب الزوايا لتغيير الحجم | stories | JSX | الملف غير محوَّل |
| components/StoryCropOverlay.tsx | 473 | الأصلية | stories | literal عربي | الملف غير محوَّل |
| components/StoryDmCard.tsx | 118 | تمت الإشارة إليك | stories | literal عربي | الملف غير محوَّل |
| components/StoryDmCard.tsx | 128 | هذه القصة لم تعد متاحة | stories | JSX | الملف غير محوَّل |
| components/StoryDmCard.tsx | 162 | عرض القصة الأصلية | stories | سمة JSX | الملف غير محوَّل |
| components/StoryDmCard.tsx | 175 | إضافة إلى القصة | stories | literal عربي | الملف غير محوَّل |
| components/StoryDmCard.tsx | 175 | إضافة إلى قصتك | stories | literal عربي | الملف غير محوَّل |
| components/StoryDmCard.tsx | 179 | هذه القصة لم تعد متاحة | stories | literal عربي | الملف غير محوَّل |
| components/StoryDmCard.tsx | 179 | قصة من ${…} | stories | ديناميكي (template) | الملف غير محوَّل |
| components/StoryDmCard.tsx | 183 | هذه القصة لم تعد متاحة | stories | literal عربي | الملف غير محوَّل |
| components/StoryDmCard.tsx | 183 | قصة من ${…} | stories | ديناميكي (template) | الملف غير محوَّل |
| components/StoryEditorTools.tsx | 42 | نص | stories | literal عربي | الملف غير محوَّل |
| components/StoryEditorTools.tsx | 43 | ملصق صورة | stories | literal عربي | الملف غير محوَّل |
| components/StoryEditorTools.tsx | 44 | موسيقى | stories | literal عربي | الملف غير محوَّل |
| components/StoryEditorTools.tsx | 45 | فلاتر | stories | literal عربي | الملف غير محوَّل |
| components/StoryEditorTools.tsx | 46 | إشارة | stories | literal عربي | الملف غير محوَّل |
| components/StoryEditorTools.tsx | 47 | رسم | stories | literal عربي | الملف غير محوَّل |
| components/StoryEditorTools.tsx | 85 | أدوات إضافية | stories | سمة JSX | الملف غير محوَّل |
| components/StoryEditorTools.tsx | 523 | إغلاق محرر القصة | stories | سمة JSX | الملف غير محوَّل |
| components/StoryEditorTools.tsx | 524 | إغلاق القصة | stories | سمة JSX | الملف غير محوَّل |
| components/StoryEditorTools.tsx | 530 | محرر النص | stories | JSX | الملف غير محوَّل |
| components/StoryEditorTools.tsx | 537 | تم | stories | JSX | الملف غير محوَّل |
| components/StoryEditorTools.tsx | 551 | حجم خط الستوري | stories | سمة JSX | الملف غير محوَّل |
| components/StoryEditorTools.tsx | 619 | اكتب شيئاً... | stories | سمة JSX | الملف غير محوَّل |
| components/StoryEditorTools.tsx | 717 | إزالة الصوت من القصة | stories | سمة JSX | الملف غير محوَّل |
| components/StoryEditorTools.tsx | 748 | قلم انسيابي | stories | literal عربي | الملف غير محوَّل |
| components/StoryEditorTools.tsx | 749 | قلم السهم | stories | literal عربي | الملف غير محوَّل |
| components/StoryEditorTools.tsx | 750 | قلم التمييز | stories | literal عربي | الملف غير محوَّل |
| components/StoryEditorTools.tsx | 751 | قلم النيون | stories | literal عربي | الملف غير محوَّل |
| components/StoryEditorTools.tsx | 752 | ممحاة | stories | literal عربي | الملف غير محوَّل |
| components/StoryEditorTools.tsx | 790 | أدوات الرسم | stories | سمة JSX | الملف غير محوَّل |
| components/StoryEditorTools.tsx | 800 | تراجع عن آخر خطوة رسم | stories | سمة JSX | الملف غير محوَّل |
| components/StoryEditorTools.tsx | 828 | تم | stories | JSX | الملف غير محوَّل |
| components/StoryEditorTools.tsx | 843 | سمك القلم | stories | سمة JSX | الملف غير محوَّل |
| components/StoryEditorTools.tsx | 857 | لون الرسم ${…} | stories | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/StoryEditorTools.tsx | 866 | اختيار لون من الصورة | stories | سمة JSX | الملف غير محوَّل |
| components/StoryEditorTools.tsx | 867 | اختيار لون من الصورة | stories | سمة JSX | الملف غير محوَّل |
| components/StoryEditorTools.tsx | 877 | اختيار لون مخصص | stories | سمة JSX | الملف غير محوَّل |
| components/StoryExpirySlider.tsx | 22 | مدة عرض الستوري بالثواني | stories | سمة JSX | الملف غير محوَّل |
| components/StoryFilterBar.tsx | 22 | سطوع | stories | literal عربي | الملف غير محوَّل |
| components/StoryFilterBar.tsx | 23 | تباين | stories | literal عربي | الملف غير محوَّل |
| components/StoryFilterBar.tsx | 24 | تشبع | stories | literal عربي | الملف غير محوَّل |
| components/StoryFilterBar.tsx | 25 | حرارة | stories | literal عربي | الملف غير محوَّل |
| components/StoryFilterBar.tsx | 26 | وضوح | stories | literal عربي | الملف غير محوَّل |
| components/StoryFilterBar.tsx | 44 | الفلاتر | stories | JSX | الملف غير محوَّل |
| components/StoryFilterBar.tsx | 54 | تعديل | stories | JSX | الملف غير محوَّل |
| components/StoryFilterBar.tsx | 61 | إعادة | stories | JSX | الملف غير محوَّل |
| components/StoryFilterBar.tsx | 66 | إغلاق الفلاتر | stories | سمة JSX | الملف غير محوَّل |
| components/StoryImageSticker.tsx | 42 | مربع | stories | literal عربي | الملف غير محوَّل |
| components/StoryImageSticker.tsx | 43 | دائرة | stories | literal عربي | الملف غير محوَّل |
| components/StoryImageSticker.tsx | 44 | مستطيل | stories | literal عربي | الملف غير محوَّل |
| components/StoryImageSticker.tsx | 45 | مثلث | stories | literal عربي | الملف غير محوَّل |
| components/StoryImageSticker.tsx | 46 | قلب | stories | literal عربي | الملف غير محوَّل |
| components/StoryImageSticker.tsx | 47 | نجمة | stories | literal عربي | الملف غير محوَّل |
| components/StoryImageSticker.tsx | 48 | مُعين | stories | literal عربي | الملف غير محوَّل |
| components/StoryImageSticker.tsx | 49 | سداسي | stories | literal عربي | الملف غير محوَّل |
| components/StoryImageSticker.tsx | 355 | ملصق صورة بشكل ${…}؛ اضغط لتغيير الشكل | stories | ديناميكي (template) | الملف غير محوَّل |
| components/StoryImageSticker.tsx | 355 | }؛ اضغط لتغيير الشكل` | stories | literal عربي | الملف غير محوَّل |
| components/StoryMentionPicker.tsx | 146 | الإشارة إلى أشخاص | stories | سمة JSX | الملف غير محوَّل |
| components/StoryMentionPicker.tsx | 151 | الإشارة إلى أشخاص | stories | JSX | الملف غير محوَّل |
| components/StoryMentionPicker.tsx | 154 | محدد | stories | JSX | الملف غير محوَّل |
| components/StoryMentionPicker.tsx | 164 | تم | stories | JSX | الملف غير محوَّل |
| components/StoryMentionPicker.tsx | 169 | إغلاق | stories | سمة JSX | الملف غير محوَّل |
| components/StoryMentionPicker.tsx | 184 | ابحث بالاسم أو اسم المستخدم | stories | سمة JSX | الملف غير محوَّل |
| components/StoryMentionPicker.tsx | 196 | تعذّر تحميل الحسابات، حاول لاحقاً | stories | JSX | الملف غير محوَّل |
| components/StoryMentionPicker.tsx | 242 | تحميل المزيد | stories | JSX | الملف غير محوَّل |
| components/StoryTextToolbar.tsx | 134 | خطوط عربية | stories | JSX | الملف غير محوَّل |
| components/StoryTextToolbar.tsx | 145 | خطاً | stories | JSX | الملف غير محوَّل |
| components/StoryTextToolbar.tsx | 172 | لون ${…} | stories | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/StoryTextToolbar.tsx | 194 | لون مخصص / قطارة | stories | JSX | الملف غير محوَّل |
| components/StoryTextToolbar.tsx | 200 | اختيار لون مخصص | stories | سمة JSX | الملف غير محوَّل |
| components/StoryTextToolbar.tsx | 233 | تعديل الخط | stories | سمة JSX | الملف غير محوَّل |
| components/StoryTextToolbar.tsx | 243 | ألوان النص | stories | سمة JSX | الملف غير محوَّل |
| components/StoryTextToolbar.tsx | 263 | حركات النص | stories | سمة JSX | الملف غير محوَّل |
| components/StoryTextToolbar.tsx | 284 | خلفية النص: ${…} | stories | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/StoryTextToolbar.tsx | 302 | أيقونة قادمة | stories | سمة JSX | الملف غير محوَّل |
| components/StoryViewer.tsx | 301 | عارض القصص | stories | سمة JSX | الملف غير محوَّل |
| components/TwemojiText.tsx | 20 | الوجوه والمشاعر | common | literal عربي | الملف غير محوَّل |
| components/TwemojiText.tsx | 21 | الأشخاص والجسم | common | literal عربي | الملف غير محوَّل |
| components/TwemojiText.tsx | 22 | الحيوانات والطبيعة | common | literal عربي | الملف غير محوَّل |
| components/TwemojiText.tsx | 23 | الطعام والشراب | common | literal عربي | الملف غير محوَّل |
| components/TwemojiText.tsx | 24 | السفر والأماكن | common | literal عربي | الملف غير محوَّل |
| components/TwemojiText.tsx | 25 | الأنشطة | common | literal عربي | الملف غير محوَّل |
| components/TwemojiText.tsx | 26 | الأشياء | common | literal عربي | الملف غير محوَّل |
| components/TwemojiText.tsx | 27 | الرموز | common | literal عربي | الملف غير محوَّل |
| components/TwemojiText.tsx | 28 | الأعلام | common | literal عربي | الملف غير محوَّل |
| components/UserSuggestionCard.tsx | 58 | مستخدم | search | literal عربي | الملف غير محوَّل |
| components/UserSuggestionCard.tsx | 90 | فتح ملف ${…} | search | ديناميكي (template) | الملف غير محوَّل |
| components/UserSuggestionCard.tsx | 90 | فتح ملف المستخدم | search | literal عربي | الملف غير محوَّل |
| components/UserSuggestionCard.tsx | 158 | تخطي الاقتراح | search | سمة JSX | الملف غير محوَّل |
| components/VerifiedBadge.tsx | 32 | حساب موثّق | common | سمة JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 57 | حر / أصلي | common | literal عربي | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 256 | تعذر الاتصال بالحسابات الآن. | common | literal عربي | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 280 | تعذر تحميل الحسابات. حاول مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 292 | تعذر تحميل الحسابات. حاول مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 585 | سيتم الإشارة إلى ${…} ${…} في المنشور. | common | ديناميكي (template) | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 585 | شخص | common | literal عربي | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 585 | أشخاص | common | literal عربي | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 585 | } في المنشور.` | common | literal عربي | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 707 | معاينة الفيديو المختار | common | سمة JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 711 | إلغاء | common | JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 712 | قص مدة الفيديو | common | JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 714 | حفظ القص | common | JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 719 | إلغاء | common | JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 720 | قص إطار الفيديو | common | JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 722 | حفظ الإطار | common | JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 727 | إلغاء | common | JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 728 | تغيير الغلاف | common | JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 730 | حفظ الغلاف | common | JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 735 | إغلاق معاينة الفيديو | common | سمة JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 738 | معاينة الفيديو | common | JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 739 | التالي | common | JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 776 | تغيير إطار القص من الزاوية ${…} | common | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 830 | الصوت الأصلي مكتوم عند إرفاق موسيقى | common | literal عربي | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 830 | تشغيل الصوت | common | literal عربي | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 830 | كتم الصوت | common | literal عربي | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 852 | تحديد مدة الفيديو | common | سمة JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 861 | شريط الفيديو المصغّر؛ اسحب مقابض التحديد | common | سمة JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 880 | اسحب لتحديد بداية المقطع | common | سمة JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 893 | اسحب لتحديد نهاية المقطع | common | سمة JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 906 | اسحب المقابض لتحديد المقطع | common | JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 913 | قص إطار الفيديو | common | سمة JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 915 | حرّك الفيديو أو اسحب مقابض الزوايا | common | JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 918 | نسبة أبعاد الفيديو | common | سمة JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 932 | التكبير | common | JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 936 | تكبير إطار الفيديو | common | سمة JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 951 | تغيير غلاف الفيديو | common | سمة JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 953 | يظهر الغلاف في الشبكة وقبل تشغيل الفيديو | common | JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 954 | غلاف محدد | common | JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 958 | معاينة الغلاف | common | سمة JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 963 | التقاط إطار من الفيديو | common | JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 966 | من الجهاز | common | JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 981 | إزالة الغلاف | common | JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 988 | الإشارة إلى حساب | common | سمة JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 991 | الإشارة إلى حساب | common | JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 994 | محدد | common | JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 998 | إغلاق اختيار الإشارة | common | سمة JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 1008 | ابحث بالاسم أو اسم المستخدم | common | سمة JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 1053 | تغيير الصوت من مكتبة الأصوات | common | literal عربي | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 1053 | اختيار صوت من مكتبة الأصوات | common | literal عربي | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 1055 | الصوت مرفق | common | literal عربي | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 1055 | موسيقى | common | literal عربي | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 1059 | قص المدة | common | JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 1063 | قص الإطار | common | JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 1067 | تغيير الغلاف | common | JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 1071 | منشن | common | JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 1080 | صوت من المكتبة | common | JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 1082 | إزالة الصوت | common | سمة JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 1104 | سيتم الإشارة إلى | common | JSX | الملف غير محوَّل |
| components/VideoPreviewModal.tsx | 1104 | في المنشور. | common | JSX | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 85 | تطبيق المصادقة | common | literal عربي | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 151 | تعذر تحديث حالة التحقق بخطوتين على الخادم. | common | literal عربي | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 167 | امسح رمز QR بتطبيق المصادقة، ثم أدخل الرمز لتأكيد التفعيل. | common | literal عربي | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 187 | تم تفعيل التحقق بخطوتين. ستحتاج الرمز عند كل دخول جديد. | common | literal عربي | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 207 | تم تعطيل التحقق بخطوتين بعد إثبات الرمز. | common | literal عربي | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 239 | تم تعطيل الحساب مؤقتاً، لكن ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 262 | جارٍ تحميل إعدادات الحساب... | common | JSX | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 268 | إعدادات الحساب | common | JSX | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 276 | البريد الإلكتروني | common | JSX | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 277 | البريد الحالي: | common | JSX | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 279 | طلب معلّق: | common | JSX | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 279 | — لم يتغيّر البريد بعد. | common | JSX | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 286 | البريد الجديد | common | سمة JSX | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 293 | جارٍ الإرسال... | common | literal عربي | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 293 | إرسال رابط التأكيد | common | literal عربي | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 299 | كلمة المرور | common | JSX | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 301 | تغيير كلمة المرور يبقى في مكان واحد: إعدادات الملف الشخصي، بالتحقق من كلمة المرور الحالية ثم التحديث. لا نُكرّر النموذج هنا لتفادي واجهتين متعارضتين، وقد بقي سل | common | JSX | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 305 | فتح إعدادات الملف الشخصي لتغيير كلمة المرور | common | JSX | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 309 | رقم الهاتف الإضافي | common | JSX | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 310 | يُدار من إعدادات الملف الشخصي: دخول بالرقم وكلمة المرور، بلا SMS وبلا OTP. | common | JSX | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 314 | التحقق بخطوتين | common | JSX | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 316 | الحالة: | common | JSX | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 316 | مفعّل | common | literal عربي | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 316 | غير مفعّل | common | literal عربي | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 316 | · العوامل المؤكدة: | common | JSX | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 316 | · المستوى: | common | JSX | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 319 | يلزم إكمال التحقق (aal2) لتعديل الإعدادات الحساسة. | common | JSX | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 324 | جارٍ التحضير... | common | literal عربي | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 324 | تفعيل التحقق بخطوتين | common | literal عربي | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 330 | رمز QR لتطبيق المصادقة | common | سمة JSX | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 331 | السر: | common | JSX | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 337 | الرمز المكوّن من 6 أرقام | common | سمة JSX | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 344 | جارٍ التحقق... | common | literal عربي | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 344 | تأكيد التفعيل | common | literal عربي | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 356 | الرمز الحالي لتعطيل العامل | common | سمة JSX | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 363 | جارٍ التعطيل... | common | literal عربي | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 363 | تعطيل التحقق بخطوتين | common | literal عربي | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 372 | الأجهزة والجلسات | common | JSX | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 373 | تعذر تحميل الجلسات الآن. | common | JSX | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 378 | الجلسة الحالية | common | JSX | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 379 | آخر نشاط: | common | JSX | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 384 | جارٍ إنهاء الجلسات... | common | literal عربي | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 384 | تسجيل الخروج من جميع الأجهزة الأخرى | common | literal عربي | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 390 | تعطيل الحساب مؤقتاً | common | JSX | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 391 | يُنهي الجلسات الأخرى، ويُعاد التفعيل عند الدخول التالي بعد التحقق. | common | JSX | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 393 | جارٍ التعطيل... | common | literal عربي | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 393 | تعطيل الحساب | common | literal عربي | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 398 | حذف الحساب نهائياً | common | JSX | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 399 | اكتب « | common | JSX | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 399 | » للتأكيد. الوسائط تدخل طابور الحذف بعد حذف الحساب. | common | JSX | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 413 | جارٍ الحذف... | common | literal عربي | الملف غير محوَّل |
| components/account/AccountSettingsPanel.tsx | 413 | حذف نهائي | common | literal عربي | الملف غير محوَّل |
| components/ads/AdFailureNote.tsx | 23 | تشخيص فشل الإعلان (Debug) | ads | JSX | الملف غير محوَّل |
| components/ads/AdFrame.tsx | 160 | إعلان | ads | سمة JSX | الملف غير محوَّل |
| components/ads/AdFrame.tsx | 164 | إعلان | ads | JSX | الملف غير محوَّل |
| components/ads/NativeAdFrame.tsx | 521 | إعلان | ads | literal عربي | الملف غير محوَّل |
| components/ads/NativeAdFrame.tsx | 528 | إعلان | ads | JSX | الملف غير محوَّل |
| components/ads/NativeAdFrame.tsx | 529 | ممول | ads | JSX | الملف غير محوَّل |
| components/ads/PopularityAdBanner.tsx | 549 | إعلان | ads | literal عربي | الملف غير محوَّل |
| components/ads/PopularityAdBanner.tsx | 558 | إعلان | ads | JSX | الملف غير محوَّل |
| components/ads/PopularityAdBanner.tsx | 560 | ممول | ads | JSX | الملف غير محوَّل |
| components/ads/ReelAdSlide.tsx | 491 | إعلان | ads | سمة JSX | الملف غير محوَّل |
| components/ads/ReelAdSlide.tsx | 498 | إعلان | ads | JSX | الملف غير محوَّل |
| components/ads/ReelAdSlide.tsx | 500 | ممول | ads | JSX | الملف غير محوَّل |
| components/ads/StoryAdOverlay.tsx | 149 | إعلان القصص | ads | literal عربي | الملف غير محوَّل |
| components/ads/StoryAdOverlay.tsx | 157 | إعلان | ads | JSX | الملف غير محوَّل |
| components/ads/StoryAdOverlay.tsx | 163 | تخطّي | ads | JSX | الملف غير محوَّل |
| components/branding/aaniWelcomeTimeline.ts | 43 | أهلاً بك في آني | common | literal عربي | الملف غير محوَّل |
| components/comments/CommentComposer.tsx | 71 | الرد على | comments | JSX | الملف غير محوَّل |
| components/comments/CommentComposer.tsx | 96 | إلغاء الرد | comments | سمة JSX | الملف غير محوَّل |
| components/comments/CommentComposer.tsx | 115 | نشر التعليق | comments | سمة JSX | الملف غير محوَّل |
| components/comments/CommentComposer.tsx | 133 | اختيار ملصق | comments | سمة JSX | الملف غير محوَّل |
| components/comments/CommentComposer.tsx | 141 | إضافة ${…} | comments | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/comments/CommentComposer.tsx | 155 | اكتب رداً... | comments | literal عربي | الملف غير محوَّل |
| components/comments/CommentComposer.tsx | 155 | إضافة تعليق... | comments | literal عربي | الملف غير محوَّل |
| components/comments/CommentComposer.tsx | 159 | اكتب رداً | comments | literal عربي | الملف غير محوَّل |
| components/comments/CommentComposer.tsx | 159 | إضافة تعليق | comments | literal عربي | الملف غير محوَّل |
| components/comments/CommentComposer.tsx | 167 | إشارة @ | comments | سمة JSX | الملف غير محوَّل |
| components/comments/CommentComposer.tsx | 168 | إضافة إشارة | comments | سمة JSX | الملف غير محوَّل |
| components/comments/CommentComposer.tsx | 177 | ملصقات | comments | سمة JSX | الملف غير محوَّل |
| components/comments/CommentComposer.tsx | 178 | اختيار ملصق | comments | سمة JSX | الملف غير محوَّل |
| components/comments/CommentMediaPicker.tsx | 18 | إرفاق صورة | comments | سمة JSX | الملف غير محوَّل |
| components/comments/CommentMediaPicker.tsx | 19 | إرفاق صورة | comments | سمة JSX | الملف غير محوَّل |
| components/comments/CommentMediaPicker.tsx | 36 | حجم الصورة يجب ألا يتجاوز 10 ميغابايت | comments | toast/alert | الملف غير محوَّل |
| components/comments/CommentMediaPreview.tsx | 11 | معاينة الصورة المرفقة | comments | سمة JSX | الملف غير محوَّل |
| components/comments/CommentMediaPreview.tsx | 19 | إزالة الصورة | comments | سمة JSX | الملف غير محوَّل |
| components/comments/CommentMentionSuggestions.tsx | 25 | اقتراحات المنشن | comments | سمة JSX | الملف غير محوَّل |
| components/comments/CommentsList.tsx | 76 | إعادة المحاولة | comments | JSX | الملف غير محوَّل |
| components/gifts/BlueGemGiftAnimation.tsx | 22 | جوهرة زرقاء بأشعة متحركة | gifts | سمة JSX | الملف غير محوَّل |
| components/gifts/DoubleHeartsGiftAnimation.tsx | 30 | قلبان أحمران متداخلان بتلوين غواش زيتي متجانس | gifts | سمة JSX | الملف غير محوَّل |
| components/gifts/GiftVisual.tsx | 22 | باقة ورد | gifts | literal عربي | الملف غير محوَّل |
| components/gifts/GiftVisual.tsx | 23 | الأسد الذهبي | gifts | literal عربي | الملف غير محوَّل |
| components/gifts/GiftVisual.tsx | 24 | جوهرة | gifts | literal عربي | الملف غير محوَّل |
| components/gifts/GiftVisual.tsx | 25 | تاج ذهبي | gifts | literal عربي | الملف غير محوَّل |
| components/gifts/GiftVisual.tsx | 26 | تاج | gifts | literal عربي | الملف غير محوَّل |
| components/gifts/GiftVisual.tsx | 43 | وردة | gifts | literal عربي | الملف غير محوَّل |
| components/gifts/GiftVisual.tsx | 44 | قلب | gifts | literal عربي | الملف غير محوَّل |
| components/gifts/GiftVisual.tsx | 53 | النجوم | gifts | literal عربي | الملف غير محوَّل |
| components/gifts/GoldenCrownGiftAnimation.tsx | 38 | تاج ذهبي مبسط | gifts | سمة JSX | الملف غير محوَّل |
| components/gifts/GoldenLionGiftAnimation.tsx | 38 | رسم متجه متحرك لرأس أسد هندسي ذهبي بروفيل جانبي | gifts | سمة JSX | الملف غير محوَّل |
| components/gifts/TripleStarsGiftAnimation.tsx | 24 | نجوم ثلاثية متلألئة | gifts | سمة JSX | الملف غير محوَّل |
| components/messages/ConversationComposerGate.tsx | 93 | تم إلغاء الحظر. | messages | toast/alert | الملف غير محوَّل |
| components/messages/ConversationComposerGate.tsx | 97 | تعذر إلغاء الحظر. حاول مرة أخرى. | messages | literal عربي | الملف غير محوَّل |
| components/messages/ConversationComposerGate.tsx | 113 | هذا الحساب غير متوفر | messages | JSX | الملف غير محوَّل |
| components/messages/ConversationComposerGate.tsx | 129 | جارٍ... | messages | literal عربي | الملف غير محوَّل |
| components/messages/ConversationComposerGate.tsx | 129 | إلغاء الحظر | messages | literal عربي | الملف غير محوَّل |
| components/profile/ProfileContentPreview.tsx | 149 | فتح الريل في عارض الملف الشخصي | common | literal عربي | الملف غير محوَّل |
| components/profile/ProfileContentPreview.tsx | 150 | فتح المنشور في عارض الملف الشخصي | common | literal عربي | الملف غير محوَّل |
| components/profile/ProfileContentPreview.tsx | 191 | منشور | common | literal عربي | الملف غير محوَّل |
| components/profile/ProfileContentPreview.tsx | 207 | نص | common | JSX | الملف غير محوَّل |
| components/profile/ProfileContentPreview.tsx | 227 | أبرز القصص | common | literal عربي | الملف غير محوَّل |
| components/profile/ProfileContentPreview.tsx | 244 | إضافة إلى أبرز القصص | common | سمة JSX | الملف غير محوَّل |
| components/profile/ProfileContentPreview.tsx | 249 | إضافة | common | JSX | الملف غير محوَّل |
| components/profile/ProfileContentPreview.tsx | 261 | عرض مجموعة ${…} | common | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/profile/ProfileContentPreview.tsx | 310 | عرض القصة | common | سمة JSX | الملف غير محوَّل |
| components/share/ShareComposerFooter.tsx | 24 | أضف رسالة (اختياري) | common | سمة JSX | الملف غير محوَّل |
| components/share/ShareComposerFooter.tsx | 39 | إرسال ( | common | JSX | الملف غير محوَّل |
| components/share/ShareComposerFooter.tsx | 42 | اختر شخصاً | common | JSX | الملف غير محوَّل |
| components/share/ShareMethodActions.tsx | 41 | مشاركة عبر | common | JSX | الملف غير محوَّل |
| components/share/ShareMethodActions.tsx | 46 | إلغاء الإعادة | common | literal عربي | الملف غير محوَّل |
| components/share/ShareMethodActions.tsx | 46 | إعادة النشر | common | literal عربي | الملف غير محوَّل |
| components/share/ShareMethodActions.tsx | 50 | واتساب | common | سمة JSX | الملف غير محوَّل |
| components/share/ShareMethodActions.tsx | 51 | إنستغرام | common | سمة JSX | الملف غير محوَّل |
| components/share/ShareMethodActions.tsx | 52 | نسخ الرابط | common | سمة JSX | الملف غير محوَّل |
| components/share/ShareMethodActions.tsx | 53 | سناب شات | common | سمة JSX | الملف غير محوَّل |
| components/share/ShareMethodActions.tsx | 54 | تيليجرام | common | سمة JSX | الملف غير محوَّل |
| components/share/ShareMethodActions.tsx | 55 | رسالة نصية | common | سمة JSX | الملف غير محوَّل |
| components/share/ShareMethodActions.tsx | 56 | بريد | common | سمة JSX | الملف غير محوَّل |
| components/share/ShareMethodActions.tsx | 57 | المزيد | common | سمة JSX | الملف غير محوَّل |
| components/share/ShareRecipientList.tsx | 24 | الأصدقاء والمتابَعون | common | JSX | الملف غير محوَّل |
| components/share/ShareRecipientList.tsx | 27 | تم اختيار | common | JSX | الملف غير محوَّل |
| components/share/ShareSheet.tsx | 106 | تعذر الإرسال: لا يوجد اتصال بقاعدة البيانات | common | toast/alert | الملف غير محوَّل |
| components/share/ShareSheet.tsx | 162 | تعذر إرسال المنشور. تحقق من الاتصال وحاول مجدداً. | common | toast/alert | الملف غير محوَّل |
| components/share/ShareSheet.tsx | 168 | تم إرسال المنشور | common | literal عربي | الملف غير محوَّل |
| components/share/ShareSheet.tsx | 168 | تم إرسال المنشور إلى ${…} أشخاص | common | ديناميكي (template) | الملف غير محوَّل |
| components/share/ShareSheet.tsx | 168 | } أشخاص` | common | literal عربي | الملف غير محوَّل |
| components/share/ShareSheet.tsx | 169 | تم إرسال المنشور إلى ${…} من ${…}، وتعذر إرسال ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| components/share/ShareSheet.tsx | 169 | } من ${ | common | literal عربي | الملف غير محوَّل |
| components/share/ShareSheet.tsx | 169 | }، وتعذر إرسال ${ | common | literal عربي | الملف غير محوَّل |
| components/share/ShareSheet.tsx | 188 | تعذر إرسال المنشور. حاول مرة أخرى. | common | toast/alert | الملف غير محوَّل |
| components/share/ShareSheet.tsx | 199 | تم نسخ رابط المنشور | common | toast/alert | الملف غير محوَّل |
| components/share/ShareSheet.tsx | 202 | تعذر نسخ الرابط | common | toast/alert | الملف غير محوَّل |
| components/share/ShareSheet.tsx | 215 | منشور على آني | common | literal عربي | الملف غير محوَّل |
| components/share/ShareSheet.tsx | 229 | منشور على آني | common | literal عربي | الملف غير محوَّل |
| components/share/ShareSheet.tsx | 288 | مشاركة المنشور | common | سمة JSX | الملف غير محوَّل |
| components/share/ShareSheet.tsx | 347 | منشور على آني | common | literal عربي | الملف غير محوَّل |
| components/share/ShareSheetHeader.tsx | 21 | إغلاق | common | سمة JSX | الملف غير محوَّل |
| components/share/ShareSheetHeader.tsx | 27 | إرسال إلى | common | JSX | الملف غير محوَّل |
| components/share/ShareSheetHeader.tsx | 32 | بحث | common | سمة JSX | الملف غير محوَّل |
| components/share/ShareSheetHeader.tsx | 50 | ابحث بالاسم أو اسم المستخدم... | common | سمة JSX | الملف غير محوَّل |
| components/share/ShareSheetHeader.tsx | 57 | مسح البحث | common | سمة JSX | الملف غير محوَّل |
| components/shell/AaniRefreshIndicator.tsx | 163 | جارٍ تحديث المحتوى | common | سمة JSX | الملف غير محوَّل |
| components/shell/Shell.tsx | 96 | تعذر التحقق من حالة تجهيز الفيديو. | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 102 | فشلت معالجة الفيديو. | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 182 | آني Aani | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 360 | تم اختيار الصوت: ${…} | common | toast/alert (ديناميكي) | الملف غير محوَّل |
| components/shell/Shell.tsx | 360 | تم اختيار الصوت: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| components/shell/Shell.tsx | 360 | الصوت المختار | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 374 | تم اختيار الصوت — أضف نصاً أو صورة أو فيديو ثم انشر. | common | toast/alert | الملف غير محوَّل |
| components/shell/Shell.tsx | 1228 | [messages] تعذر تأكيد تسليم الرسائل (${…}): | common | ديناميكي (template) | الملف غير محوَّل |
| components/shell/Shell.tsx | 1448 | تعذر تجهيز الصور المختارة. حاول اختيارها مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 1644 | إعدادات الاتصال بقاعدة البيانات غير مكتملة في Secrets. | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 1662 | إشارات | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 1676 | نص المنشور يتجاوز الحد الأقصى البالغ 2000 حرف. اختصر النص قبل النشر. | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 1718 | غلاف | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 1841 | انتهت مهلة النشر (90 ثانية) قبل اكتمال الرفع أو الحفظ. بقيت بيانات المنشور في النموذج — يمكنك إعادة المحاولة. | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 1846 | بدء النشر | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 1856 | أُلغيت محاولة النشر. | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 1862 | أُلغيت محاولة النشر. | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 1867 | أُلغيت محاولة النشر. | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 1921 | انتهت مهلة النشر (90 ثانية) قبل اكتمال الرفع أو الحفظ. بقيت بيانات المنشور في النموذج — يمكنك إعادة المحاولة. | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 1924 | حدث خطأ غير متوقع أثناء النشر. | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 1925 | تعذر نشر المنشور. تحقق من الاتصال ثم حاول مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 1927 | تعذر نشر المنشور. تحقق من الاتصال ثم حاول مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 1939 | ضغط وتجهيز الملف | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 1940 | جلب توقيع الرفع من الخادم | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 1941 | الرفع الفعلي إلى ImageKit | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 1963 | ضغط وتجهيز الملف | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 1964 | استخراج الصوت وربط سجل الأصوات | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 1967 | جلب توقيع الرفع من الخادم | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 1974 | جارٍ تحسين الجودة...${…} | common | ديناميكي (template) | الملف غير محوَّل |
| components/shell/Shell.tsx | 1976 | جارٍ عزل الصوت...${…} | common | ديناميكي (template) | الملف غير محوَّل |
| components/shell/Shell.tsx | 1977 | جارٍ الرفع... | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 1982 | التحقق من جلسة الحساب | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 2005 | إيقاظ الخادم وفحص الجاهزية | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 2038 | ضغط وتجهيز الملف | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 2044 | ضغط وتجهيز الملف | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 2064 | الرفع الفعلي إلى ImageKit | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 2076 | غلاف | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 2097 | إنشاء سجل media_assets | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 2161 | الصوت الأصلي - ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| components/shell/Shell.tsx | 2161 | المستخدم | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 2191 | استخراج الصوت وربط سجل الأصوات | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 2200 | جارٍ عزل الصوت... ${…}% | common | ديناميكي (template) | الملف غير محوَّل |
| components/shell/Shell.tsx | 2337 | الاتصال بالخادم بطيء، جارٍ إعادة المحاولة تلقائياً… | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 2347 | حفظ المنشور في Supabase (posts.upsert) | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 2391 | فشل حفظ المنشور | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 2391 | تعذر حفظ المنشور. راجع التفاصيل التشخيصية. | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 2397 | حفظ المنشور في Supabase (posts.upsert) | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 2399 | رفضت قاعدة البيانات حفظ صف المنشور. | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 2411 | فشل حفظ المنشور: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| components/shell/Shell.tsx | 2420 | حُفظ المنشور بلا عمود الوجهة: طبّق الترحيل 20261126000000_post_destinations.sql على Supabase ليظهر الريل في تبويب الريلز. | common | toast/alert | الملف غير محوَّل |
| components/shell/Shell.tsx | 2428 | التحقق من الصف المحفوظ | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 2446 | تم حفظ المنشور لكن قاعدة البيانات لا تسمح بقراءته؛ راجع سياسة SELECT في جدول posts. | common | toast/alert | الملف غير محوَّل |
| components/shell/Shell.tsx | 2467 | معالجة الفيديو بعد الحفظ | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 2486 | تعذر تجهيز نسخة الفيديو المعالجة. | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 2504 | تعذر تجهيز نسخة الفيديو المعالجة. | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 2513 | تم نشر الفيديو الأصلي، لكن تعذرت معالجة نسخة التشغيل. الأصل محفوظ ويمكن تشغيله. | common | toast/alert | الملف غير محوَّل |
| components/shell/Shell.tsx | 2559 | فشل نشر المنشور | common | literal عربي | الملف غير محوَّل |
| components/shell/Shell.tsx | 2559 | تعذر نشر المنشور. راجع التفاصيل التشخيصية ثم أعد المحاولة. | common | literal عربي | الملف غير محوَّل |
| components/shell/ShellTopBar.tsx | 37 | آني | common | JSX | الملف غير محوَّل |
| components/shell/ShellTopBar.tsx | 41 | فتح خيارات النشر | common | سمة JSX | الملف غير محوَّل |
| components/shell/ShellTopBar.tsx | 45 | الإعدادات | common | سمة JSX | الملف غير محوَّل |
| components/shell/ShellTopBar.tsx | 49 | الإشعارات | common | سمة JSX | الملف غير محوَّل |
| components/shell/UnifiedTopBar.tsx | 53 | الأشخاص القريبون | common | سمة JSX | الملف غير محوَّل |
| components/shell/UnifiedTopBar.tsx | 90 | Ani آني | common | سمة JSX | الملف غير محوَّل |
| components/shell/UnifiedTopBar.tsx | 100 | الإعدادات | common | سمة JSX | الملف غير محوَّل |
| components/shell/UnifiedTopBar.tsx | 110 | الإشعارات | common | سمة JSX | الملف غير محوَّل |
| components/shell/UnifiedTopBar.tsx | 124 | إضافة | common | سمة JSX | الملف غير محوَّل |
| components/stories/StoriesStrip.tsx | 32 | مستخدم | common | literal عربي | الملف غير محوَّل |
| components/stories/StoriesStrip.tsx | 89 | جارٍ نشر القصة ${…}% | common | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/stories/StoriesStrip.tsx | 112 | أصدقاء مقربون | common | سمة JSX | الملف غير محوَّل |
| components/stories/StoriesStrip.tsx | 125 | إضافة ستوري جديدة | common | سمة JSX | الملف غير محوَّل |
| components/stories/StoriesStrip.tsx | 130 | قصتك | common | JSX | الملف غير محوَّل |
| components/stories/StoriesStrip.tsx | 155 | أصدقاء مقربون | common | سمة JSX | الملف غير محوَّل |
| components/stories/StoryReplyCard.tsx | 297 | تعذر تحميل المعاينة | common | JSX | الملف غير محوَّل |
| components/stories/StoryReplyCard.tsx | 300 | إعادة المحاولة | common | JSX | الملف غير محوَّل |
| components/stories/StoryReplyCard.tsx | 308 | انتهت صلاحية الستوري | common | JSX | الملف غير محوَّل |
| components/stories/StoryReplyCard.tsx | 316 | عرض الستوري | common | سمة JSX | الملف غير محوَّل |
| components/stories/StoryReplyCard.tsx | 326 | تعذر تحميل معاينة الستوري | common | literal عربي | الملف غير محوَّل |
| components/stories/StoryReplyCard.tsx | 327 | انتهت صلاحية الستوري | common | literal عربي | الملف غير محوَّل |
| components/stories/StoryReplyCard.tsx | 336 | رددت على قصته | common | literal عربي | الملف غير محوَّل |
| components/stories/StoryReplyCard.tsx | 336 | ردّ على قصتك | common | literal عربي | الملف غير محوَّل |
| components/stories/storiesData.ts | 35 | تعذر تحديد الحساب. | common | literal عربي | الملف غير محوَّل |
| components/stories/storiesData.ts | 45 | تعذر تحميل قائمة المتابَعين. | common | literal عربي | الملف غير محوَّل |
| components/stories/storiesData.ts | 87 | تعذر جلب القصص. | common | literal عربي | الملف غير محوَّل |
| components/stories/storiesData.ts | 105 | تعذر تحميل ملفات أصحاب القصص. | common | literal عربي | الملف غير محوَّل |
| components/stories/useStoriesData.ts | 95 | تعذر تحميل قائمة المتابَعين: ${…} | common | toast/alert (ديناميكي) | الملف غير محوَّل |
| components/stories/useStoriesData.ts | 95 | تعذر تحميل قائمة المتابَعين: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| components/stories/useStoriesData.ts | 98 | تعذر تحميل القصص من قاعدة البيانات: ${…} | common | toast/alert (ديناميكي) | الملف غير محوَّل |
| components/stories/useStoriesData.ts | 98 | تعذر تحميل القصص من قاعدة البيانات: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| components/stories/useStoriesData.ts | 171 | تعذر تحميل أرشيف القصص | common | literal عربي | الملف غير محوَّل |
| components/stories/useStoriesData.ts | 172 | تعذر تحميل الأرشيف: ${…} | common | toast/alert (ديناميكي) | الملف غير محوَّل |
| components/stories/useStoriesData.ts | 172 | تعذر تحميل الأرشيف: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| components/stories/useStoriesData.ts | 330 | تعذر تحميل قصص هذا الحساب | common | toast/alert | الملف غير محوَّل |
| components/stories/useStoriesData.ts | 359 | تعذر تحميل القصص من قاعدة البيانات: ${…} | common | toast/alert (ديناميكي) | الملف غير محوَّل |
| components/stories/useStoriesData.ts | 359 | تعذر تحميل القصص من قاعدة البيانات: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| components/stories/useStoriesData.ts | 367 | لا توجد قصص متاحة لهذا الحساب | common | toast/alert | الملف غير محوَّل |
| components/stories/useStoriesData.ts | 373 | هذه القصة لم تعد متاحة | common | toast/alert | الملف غير محوَّل |
| components/stories/useStoriesData.ts | 402 | تعذر تحميل القصص. تحقق من الاتصال ثم أعد المحاولة. | common | toast/alert | الملف غير محوَّل |
| components/stories/useStoryCreationActions.ts | 208 | قصة جديدة بانتظارك | common | literal عربي | الملف غير محوَّل |
| components/stories/useStoryCreationActions.ts | 215 | } تمت الإشارة إليك بواسطة ${ | common | literal عربي | الملف غير محوَّل |
| components/stories/useStoryCreationActions.ts | 215 | } في قصته.` | common | literal عربي | الملف غير محوَّل |
| components/stories/useStoryCreationActions.ts | 329 | فشل نشر القصة (من كود النشر) | common | literal عربي | الملف غير محوَّل |
| components/stories/useStoryCreationActions.ts | 332 | تعذر نشر القصة. | common | literal عربي | الملف غير محوَّل |
| components/stories/useStoryCreationActions.ts | 417 | تم نشر القصة بنجاح | common | toast/alert | الملف غير محوَّل |
| components/stories/useStoryCreationActions.ts | 425 | فشل نشر القصة (من كود النشر) | common | literal عربي | الملف غير محوَّل |
| components/stories/useStoryCreationActions.ts | 428 | حدّث قاعدة البيانات بتشغيل ترحيل القصص ثم أعد المحاولة | common | toast/alert | الملف غير محوَّل |
| components/stories/useStoryCreationActions.ts | 430 | رفضت صلاحيات قاعدة البيانات نشر القصة. تأكد من تطبيق تحديث الخصوصية والقصص. | common | toast/alert | الملف غير محوَّل |
| components/stories/useStoryCreationActions.ts | 432 | تعذر نشر القصة: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| components/stories/useStoryCreationActions.ts | 432 | تعذر نشر القصة، حاول مرة أخرى | common | literal عربي | الملف غير محوَّل |
| components/stories/useStoryCreationActions.ts | 527 | فشل نشر القصة (من كود النشر) | common | literal عربي | الملف غير محوَّل |
| components/stories/useStoryCreationActions.ts | 530 | قاعدة البيانات لا تحتوي على إجراء نشر القصص المطلوب. طبّق آخر ترحيلات القصص في Supabase ثم أعد المحاولة. | common | toast/alert | الملف غير محوَّل |
| components/stories/useStoryCreationActions.ts | 532 | رفضت صلاحيات قاعدة البيانات نشر القصة. تحقّق من ترحيلات صلاحيات القصص في Supabase. | common | toast/alert | الملف غير محوَّل |
| components/stories/useStoryCreationActions.ts | 534 | تعذر نشر القصة: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| components/stories/useStoryCreationActions.ts | 534 | تعذر نشر القصة، تحقق من الاتصال ثم أعد المحاولة | common | literal عربي | الملف غير محوَّل |
| components/stories/useStoryViewerActions.ts | 194 | StoryViewersSheet (المشاهدات والإعجابات) | common | literal عربي | الملف غير محوَّل |
| components/stories/useStoryViewerActions.ts | 197 | فشل تحميل قائمة المشاهدين | common | literal عربي | الملف غير محوَّل |
| components/stories/useStoryViewerActions.ts | 204 | تعذر تحميل المشاهدين والإعجابات الفعلية. تحقق من ترحيل بيانات مشاهدي الستوري. | common | toast/alert | الملف غير محوَّل |
| components/stories/useStoryViewerActions.ts | 253 | تم إرسال البلاغ لمراجعة الحساب. | common | toast/alert | الملف غير محوَّل |
| components/stories/useStoryViewerActions.ts | 257 | تعذر إرسال البلاغ. تأكد من تطبيق تحديث إجراءات مشاهدي الستوري. | common | literal عربي | الملف غير محوَّل |
| components/stories/useStoryViewerActions.ts | 269 | تعذر تحديد الستوري للإبلاغ عنها. | common | toast/alert | الملف غير محوَّل |
| components/stories/useStoryViewerActions.ts | 274 | تعذر إرسال البلاغ لعدم توفر الاتصال بقاعدة البيانات. | common | toast/alert | الملف غير محوَّل |
| components/stories/useStoryViewerActions.ts | 278 | ما سبب الإبلاغ عن هذه الستوري؟ | common | literal عربي | الملف غير محوَّل |
| components/stories/useStoryViewerActions.ts | 283 | اكتب سبباً للإبلاغ عن الستوري. | common | toast/alert | الملف غير محوَّل |
| components/stories/useStoryViewerActions.ts | 287 | يجب ألا يتجاوز سبب البلاغ 1000 حرف. | common | toast/alert | الملف غير محوَّل |
| components/stories/useStoryViewerActions.ts | 300 | سبق أن أبلغت عن هذه الستوري. | common | toast/alert | الملف غير محوَّل |
| components/stories/useStoryViewerActions.ts | 305 | تم إرسال البلاغ لمراجعته. | common | toast/alert | الملف غير محوَّل |
| components/stories/useStoryViewerActions.ts | 310 | جدول بلاغات القصص غير مهيأ. طبّق migration 20261117000000_story_reports.sql على Supabase. | common | toast/alert | الملف غير محوَّل |
| components/stories/useStoryViewerActions.ts | 312 | تعذر إرسال البلاغ بسبب صلاحيات قاعدة البيانات. | common | toast/alert | الملف غير محوَّل |
| components/stories/useStoryViewerActions.ts | 314 | تعذر إرسال البلاغ. حاول مرة أخرى. | common | toast/alert | الملف غير محوَّل |
| components/stories/useStoryViewerActions.ts | 322 | هل تريد حظر ${…}؟ سيُمنع من مشاهدة قصصك والتواصل معك. | common | ديناميكي (template) | الملف غير محوَّل |
| components/stories/useStoryViewerActions.ts | 322 | }؟ سيُمنع من مشاهدة قصصك والتواصل معك.` | common | literal عربي | الملف غير محوَّل |
| components/stories/useStoryViewerActions.ts | 332 | تم حظر الحساب ومنع التواصل وإزالة المتابعة والأصدقاء المقربين المتبادلة. | common | toast/alert | الملف غير محوَّل |
| components/stories/useStoryViewerActions.ts | 335 | تعذر حظر الحساب. تحقق من تطبيق تحديث إجراءات مشاهدي الستوري. | common | literal عربي | الملف غير محوَّل |
| components/stories/useStoryViewerActions.ts | 344 | إخفاء قصصك المستقبلية عن ${…}؟ لن تُحذف مشاهداته السابقة. | common | ديناميكي (template) | الملف غير محوَّل |
| components/stories/useStoryViewerActions.ts | 344 | }؟ لن تُحذف مشاهداته السابقة.` | common | literal عربي | الملف غير محوَّل |
| components/stories/useStoryViewerActions.ts | 350 | تم حفظ إخفاء قصصك المستقبلية عن هذا الحساب. لم تُحذف مشاهداته السابقة. | common | toast/alert | الملف غير محوَّل |
| components/stories/useStoryViewerActions.ts | 353 | تعذر حفظ إعداد الإخفاء. تحقق من تطبيق تحديث إجراءات مشاهدي الستوري. | common | literal عربي | الملف غير محوَّل |
| components/stories/useStoryViewerActions.ts | 374 | تم إلغاء المتابعة | common | toast/alert | الملف غير محوَّل |
| components/stories/useStoryViewerActions.ts | 388 | تم إلغاء طلب المتابعة | common | toast/alert | الملف غير محوَّل |
| components/stories/useStoryViewerActions.ts | 401 | سبق إرسال طلب المتابعة | common | literal عربي | الملف غير محوَّل |
| components/stories/useStoryViewerActions.ts | 401 | تم إرسال طلب المتابعة | common | literal عربي | الملف غير محوَّل |
| components/stories/useStoryViewerActions.ts | 413 | الحساب متابَع بالفعل | common | literal عربي | الملف غير محوَّل |
| components/stories/useStoryViewerActions.ts | 413 | تمت متابعة الحساب | common | literal عربي | الملف غير محوَّل |
| components/stories/useStoryViewerActions.ts | 416 | تعذر تحديث حالة المتابعة. تحقق من الاتصال والصلاحيات. | common | literal عربي | الملف غير محوَّل |
| components/stories/useStoryViewerActions.ts | 436 | تم إلغاء الإعجاب | common | toast/alert | الملف غير محوَّل |
| components/stories/useStoryViewerActions.ts | 464 | تم الإعجاب بالستوري | common | toast/alert | الملف غير محوَّل |
| components/stories/useStoryViewerActions.ts | 467 | تعذر حفظ الإعجاب. حاول مرة أخرى. | common | toast/alert | الملف غير محوَّل |
| components/story/StoryCreatorModesBar.tsx | 20 | اختيار وسائط من المعرض | stories | سمة JSX | الملف غير محوَّل |
| components/story/StoryCreatorModesBar.tsx | 28 | أنواع إنشاء المحتوى | stories | سمة JSX | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 168 | فحص الخادم فشل: ${…} | stories | ديناميكي (template) | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 177 | الخادم حيّ ويحتوي المسارات الجديدة (HTTP ${…}) — إصدار الخادم: ${…}${…} | stories | ديناميكي (template) | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 177 | }) — إصدار الخادم: ${ | stories | literal عربي | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 177 | (لاحظ: هذا الإصدار من الاستجابة الحية) | stories | literal عربي | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 182 | نقطة التوقيع حيّة (HTTP 401 يطالب بالمصادقة) لكن نقطة الرفع الاحتياطي أعادت HTTP ${…} — الخادم يعمل ببناء قديم، أعد التشغيل/النشر. | stories | ديناميكي (template) | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 182 | } — الخادم يعمل ببناء قديم، أعد التشغيل/النشر.` | stories | literal عربي | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 185 | HTTP 404 من نقطة الرفع الاحتياطي — الخادم يعمل ببناء قديم عالق لا يحتوي المسار. أعد التشغيل (Run) ثم أعد الفحص. | stories | literal عربي | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 188 | } من نقطة الرفع الاحتياطي — الخادم غير مستجيب حالياً؛ غالباً إعادة التشغيل ما زالت تجري (pnpm install + build) أو العملية توقفت. انتظر دقيقة واضغط "فحص الخادم ا | stories | literal عربي | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 191 | لا استجابة من الخادم على 8080 — عملية الخادم متوقفة. شغّل التطبيق (Run) ثم أعد الفحص. | stories | literal عربي | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 193 | حالة غير معروفة: رفع=${…} توقيع=${…} | stories | ديناميكي (template) | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 193 | } توقيع=${ | stories | literal عربي | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 238 | تقرير تشخيص نشر القصص — كامل | stories | literal عربي | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 239 | ختم الواجهة: ${…} | stories | ديناميكي (template) | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 240 | إصدار الخادم (آخر مُلاحَظ): ${…} | stories | ديناميكي (template) | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 240 | غير معروف | stories | literal عربي | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 241 | إصدار الخادم (من الفحص الحي): ${…} | stories | ديناميكي (template) | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 243 | فحص حي: ${…} | stories | ديناميكي (template) | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 245 | نقطة الرفع الاحتياطي: HTTP ${…} → ${…} | stories | ديناميكي (template) | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 248 | نقطة التوقيع: HTTP ${…} → ${…} | stories | ديناميكي (template) | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 253 | --- آخر فشل --- | stories | literal عربي | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 256 | لا يوجد حدث فشل مسجل بعد. | stories | literal عربي | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 270 | تشخيص | stories | سمة JSX | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 272 | تشخيص | stories | JSX | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 284 | لوحة تشخيص نشر القصص | stories | JSX | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 285 | إغلاق | stories | سمة JSX | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 290 | الإصدارات — Story Diagnostics / Versions | stories | JSX | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 292 | client (واجهة): | stories | JSX | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 293 | server (خادم، آخر مُلاحَظ): | stories | JSX | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 293 | غير معروف | stories | literal عربي | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 294 | server (فحص حي): | stories | JSX | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 295 | إذا اختلفت نسختا الواجهة والخادم فالعملية القديمة لا تزال تعمل | stories | JSX | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 298 | آخر فشل — Last Failure | stories | JSX | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 302 | المرحلة: [ | stories | JSX | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 310 | لا يوجد فشل مسجل في هذه الجلسة بعد. | stories | JSX | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 320 | جارٍ الفحص… | stories | literal عربي | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 320 | فحص الخادم الآن | stories | literal عربي | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 323 | تم النسخ ✓ | stories | literal عربي | الملف غير محوَّل |
| components/story/StoryErrorDiagnosticPanel.tsx | 323 | نسخ تفاصيل الخطأ بالكامل | stories | literal عربي | الملف غير محوَّل |
| components/story/StoryHeader.tsx | 71 | صاحب القصة الأصلية | stories | literal عربي | الملف غير محوَّل |
| components/story/StoryHeader.tsx | 95 | ملف ${…} | stories | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/story/StoryHeader.tsx | 95 | ناشر القصة | stories | literal عربي | الملف غير محوَّل |
| components/story/StoryHeader.tsx | 137 | ملف ${…} | stories | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/story/StoryHeader.tsx | 156 | ملف ${…} | stories | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/story/StoryHeader.tsx | 156 | ناشر القصة | stories | literal عربي | الملف غير محوَّل |
| components/story/StoryHeader.tsx | 173 | أصدقاء مقربون | stories | JSX | الملف غير محوَّل |
| components/story/StoryHeader.tsx | 191 | خيارات الستوري | stories | سمة JSX | الملف غير محوَّل |
| components/story/StoryHeader.tsx | 200 | إغلاق الستوري | stories | سمة JSX | الملف غير محوَّل |
| components/story/StoryHeader.tsx | 230 | حذف الستوري | stories | JSX | الملف غير محوَّل |
| components/story/StoryHeader.tsx | 234 | إبلاغ عن الستوري | stories | JSX | الملف غير محوَّل |
| components/story/StoryReplyControls.tsx | 123 | إعادة نشر القصة | stories | سمة JSX | الملف غير محوَّل |
| components/story/StoryReplyControls.tsx | 127 | إعادة نشر | stories | JSX | الملف غير محوَّل |
| components/story/StoryReplyControls.tsx | 135 | عرض مشاهدات الستوري | stories | سمة JSX | الملف غير محوَّل |
| components/story/StoryReplyControls.tsx | 136 | عرض المشاهدات | stories | سمة JSX | الملف غير محوَّل |
| components/story/StoryReplyControls.tsx | 174 | إلغاء الإعجاب بالستوري | stories | literal عربي | الملف غير محوَّل |
| components/story/StoryReplyControls.tsx | 174 | الإعجاب بالستوري | stories | literal عربي | الملف غير محوَّل |
| components/story/StoryReplyControls.tsx | 201 | إرسال الرد | stories | سمة JSX | الملف غير محوَّل |
| components/story/StoryReplyControls.tsx | 216 | رد على الستوري... | stories | سمة JSX | الملف غير محوَّل |
| components/story/StoryReplyControls.tsx | 217 | اكتب رداً على الستوري | stories | سمة JSX | الملف غير محوَّل |
| components/story/StoryViewersPanel.tsx | 94 | إغلاق قائمة المشاهدات | stories | سمة JSX | الملف غير محوَّل |
| components/story/StoryViewersPanel.tsx | 107 | مشاهدات الستوري | stories | سمة JSX | الملف غير محوَّل |
| components/story/StoryViewersPanel.tsx | 112 | المشاهدات والإعجابات | stories | JSX | الملف غير محوَّل |
| components/story/StoryViewersPanel.tsx | 114 | ${…} مشاهدة | stories | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/story/StoryViewersPanel.tsx | 114 | } مشاهدة` | stories | literal عربي | الملف غير محوَّل |
| components/story/StoryViewersPanel.tsx | 117 | ${…} إعجاب | stories | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/story/StoryViewersPanel.tsx | 117 | } إعجاب` | stories | literal عربي | الملف غير محوَّل |
| components/story/StoryViewersPanel.tsx | 123 | إغلاق | stories | سمة JSX | الملف غير محوَّل |
| components/story/StoryViewersPanel.tsx | 132 | جارٍ تحميل المشاهدات | stories | سمة JSX | الملف غير محوَّل |
| components/story/StoryViewersPanel.tsx | 138 | تعذر تحميل بيانات المشاهدين أو الإعجابات الفعلية. | stories | JSX | الملف غير محوَّل |
| components/story/StoryViewersPanel.tsx | 151 | تشخيص الخطأ | stories | JSX | الملف غير محوَّل |
| components/story/StoryViewersPanel.tsx | 170 | اسم المستخدم غير متاح | stories | literal عربي | الملف غير محوَّل |
| components/story/StoryViewersPanel.tsx | 185 | أعجب بالقصة ${…} | stories | ديناميكي (template) | الملف غير محوَّل |
| components/story/StoryViewersPanel.tsx | 189 | أعجب بالستوري | stories | سمة JSX | الملف غير محوَّل |
| components/story/StoryViewersPanel.tsx | 195 | خيارات ${…} | stories | سمة JSX (ديناميكي) | الملف غير محوَّل |
| components/story/StoryViewersPanel.tsx | 195 | المشاهد | stories | literal عربي | الملف غير محوَّل |
| components/story/StoryViewersPanel.tsx | 204 | الإبلاغ عن الحساب | stories | JSX | الملف غير محوَّل |
| components/story/StoryViewersPanel.tsx | 207 | حظر الحساب | stories | JSX | الملف غير محوَّل |
| components/story/StoryViewersPanel.tsx | 210 | إخفاء الستوري عنه | stories | JSX | الملف غير محوَّل |
| components/story/StoryViewersPanel.tsx | 215 | إلغاء المتابعة | stories | literal عربي | الملف غير محوَّل |
| components/story/StoryViewersPanel.tsx | 217 | إلغاء طلب المتابعة | stories | literal عربي | الملف غير محوَّل |
| components/story/StoryViewersPanel.tsx | 219 | طلب متابعة | stories | literal عربي | الملف غير محوَّل |
| components/story/StoryViewersPanel.tsx | 220 | متابعة | stories | literal عربي | الملف غير محوَّل |
| components/story/StoryViewersPanel.tsx | 246 | الإبلاغ عن الحساب | stories | JSX | الملف غير محوَّل |
| components/story/StoryViewersPanel.tsx | 257 | سبب الإبلاغ | stories | JSX | الملف غير محوَّل |
| components/story/StoryViewersPanel.tsx | 264 | رسائل أو محتوى مزعج | stories | JSX | الملف غير محوَّل |
| components/story/StoryViewersPanel.tsx | 265 | مضايقة أو تنمّر | stories | JSX | الملف غير محوَّل |
| components/story/StoryViewersPanel.tsx | 266 | خطاب كراهية | stories | JSX | الملف غير محوَّل |
| components/story/StoryViewersPanel.tsx | 267 | حساب منتحل أو مزيف | stories | JSX | الملف غير محوَّل |
| components/story/StoryViewersPanel.tsx | 268 | سبب آخر | stories | JSX | الملف غير محوَّل |
| components/story/StoryViewersPanel.tsx | 272 | تفاصيل إضافية (اختياري) | stories | JSX | الملف غير محوَّل |
| components/story/StoryViewersPanel.tsx | 283 | إلغاء | stories | JSX | الملف غير محوَّل |
| components/story/StoryViewersPanel.tsx | 286 | إرسال البلاغ | stories | literal عربي | الملف غير محوَّل |
| components/story/TextOnlyStoryCanvas.tsx | 122 | أسود ملكي | stories | literal عربي | الملف غير محوَّل |
| components/story/TextOnlyStoryCanvas.tsx | 123 | بنفسجي ووردي | stories | literal عربي | الملف غير محوَّل |
| components/story/TextOnlyStoryCanvas.tsx | 124 | أزرق ليلي | stories | literal عربي | الملف غير محوَّل |
| components/story/TextOnlyStoryCanvas.tsx | 125 | غروب | stories | literal عربي | الملف غير محوَّل |
| components/story/TextOnlyStoryCanvas.tsx | 126 | وردي | stories | literal عربي | الملف غير محوَّل |
| components/story/TextOnlyStoryCanvas.tsx | 127 | أخضر | stories | literal عربي | الملف غير محوَّل |
| components/story/TextOnlyStoryCanvas.tsx | 128 | أسود | stories | literal عربي | الملف غير محوَّل |
| components/story/TextOnlyStoryCanvas.tsx | 129 | أبيض | stories | literal عربي | الملف غير محوَّل |
| components/story/TextOnlyStoryCanvas.tsx | 130 | بنفسجي | stories | literal عربي | الملف غير محوَّل |
| components/story/TextOnlyStoryCanvas.tsx | 254 | إنشاء قصة نصية | stories | سمة JSX | الملف غير محوَّل |
| components/story/TextOnlyStoryCanvas.tsx | 345 | لوحة الرسم على خلفية القصة | stories | سمة JSX | الملف غير محوَّل |
| components/story/TextOnlyStoryCanvas.tsx | 368 | حذف | stories | JSX | الملف غير محوَّل |
| components/story/TextOnlyStoryCanvas.tsx | 378 | معاينة القصة | stories | JSX | الملف غير محوَّل |
| components/story/TextOnlyStoryCanvas.tsx | 382 | إغلاق معاينة القصة | stories | سمة JSX | الملف غير محوَّل |
| components/story/TextOnlyStoryCanvas.tsx | 395 | تغيير خلفية لوحة القصة | stories | سمة JSX | الملف غير محوَّل |
| components/story/TextOnlyStoryCanvas.tsx | 422 | لون مخصص | stories | JSX | الملف غير محوَّل |
| components/story/TextOnlyStoryCanvas.tsx | 427 | اختيار لون خلفية مخصص | stories | سمة JSX | الملف غير محوَّل |
| components/story/TextOnlyStoryCanvas.tsx | 521 | جارٍ النشر... | stories | literal عربي | الملف غير محوَّل |
| components/story/TextOnlyStoryCanvas.tsx | 521 | قصتك | stories | literal عربي | الملف غير محوَّل |
| components/story/TextOnlyStoryCanvas.tsx | 530 | الأصدقاء المقربون | stories | JSX | الملف غير محوَّل |
| features/admin-panel/components/AdminPanel.tsx | 22 | جارٍ التحقق من صلاحية الإدارة… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/AdminPanel.tsx | 32 | غير مصرّح بالدخول | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/AdminPanel.tsx | 34 | لوحة الإدارة للحسابات الإدارية المعتمدة وللحسابات المسجّلة التي مُنحت صلاحية إدارية فعلية واحدة على الأقل. لا يدخلها الحساب المالي ولا الحساب الرسمي ولا أي حساب | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/SuspensionScreen.tsx | 33 | تم استلام طلب المراجعة. سنُعلمك بالنتيجة فور الانتهاء. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/SuspensionScreen.tsx | 34 | تعذّر إرسال الطلب. حاول مجدداً. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 73 | غير متاح | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 77 | الكل | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 78 | موثّق | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 79 | غير موثّق | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 80 | موقوف إدارياً | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 81 | موقوف ذاتياً | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 86 | الأحدث | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 87 | الأقدم | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 88 | الاسم | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 277 | تم تسجيل التعطيل وتُسجّل العملية في سجل التدقيق. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 298 | أُلغي توثيق الحساب، والعملية مسجّلة في سجل التدقيق. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 299 | وُثّق الحساب، والعملية مسجّلة في سجل التدقيق. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 333 | مُنح وسام الوردة، والعملية مسجّلة في سجل التدقيق. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 334 | سُحب وسام الوردة، والعملية مسجّلة في سجل التدقيق. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 362 | لا يوجد تعطيل فعّال على هذا الحساب. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 364 | أُلغي تعطيل الحساب وتُسجّل العملية في سجل التدقيق. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 384 | نُفّذ الحذف الإداري على الخادم، والعملية مسجّلة في سجل التدقيق. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 399 | تم إلغاء التعطيل وتُسجّل العملية في سجل التدقيق. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 415 | بحث بالاسم أو اسم المستخدم أو البريد | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 416 | بحث الحسابات | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 419 | تصفية الحسابات | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 433 | ترتيب الحسابات | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 453 | } حساب` | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 453 | جارٍ عدّ الحسابات… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 457 | تحديث | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 461 | تعذّر تحميل الحسابات: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 462 | جارٍ تحميل الحسابات… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 465 | لا حسابات مطابقة. البحث يعمل على الاسم الكامل واسم المستخدم والبريد، والتصفية والترتيب على الخادم. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 510 | أُنشئ في | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 513 | معطّل | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 514 | موقوف ذاتياً | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 519 | خيارات ${…} | admin | سمة JSX (ديناميكي) | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 535 | التفاصيل لا تعرض كلمة مرور ولا رمز جلسة، وكل عرض لبيانات حساسة يُسجَّل في سجل التدقيق من الخادم. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 550 | خيارات الحساب | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 596 | تعطيل ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 600 | تعطيل ${…} | admin | JSX (ديناميكي) | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 602 | تعطيل حساب | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 606 | الحسابات المحمية (المالية والإدارية والرسمية) لا تُعطَّل: يرفض الخادم ذلك. لا يمكن تعطيل حسابك الحالي. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 609 | السبب (اختياري) | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 610 | سبب التعطيل (اختياري) | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 612 | المدة (اختيارية) | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 616 | بلا تاريخ = تعطيل دائم حتى إلغائه يدوياً أو قبول طعن. وبلا سبب يُسجَّل «قرار إداري» في سجل التدقيق. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 620 | تأكيد التعطيل | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 630 | هل تريد إلغاء توثيق هذا الحساب؟ | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 631 | هل تريد توثيق هذا الحساب؟ | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 633 | تأكيد إلغاء التوثيق | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 633 | تأكيد التوثيق | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 643 | هل تريد إلغاء تعطيل هذا الحساب؟ | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 644 | تأكيد إلغاء التعطيل | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 656 | هل تريد سحب وسام الوردة من هذا الحساب؟ | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 657 | هل تريد منح وسام الوردة لهذا الحساب؟ | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 659 | تأكيد سحب الوردة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 659 | تأكيد منح الوردة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 671 | حذف ${…} نهائياً | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 671 | } نهائياً` | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 675 | حذف ${…} نهائياً | admin | JSX (ديناميكي) | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 675 | } نهائياً` | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 677 | حذف الحساب نهائياً | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 681 | لا يمكن التراجع. يُخفى الحساب وتُزال بياناته الشخصية ووسائطه وتُعطّل الكتابة نهائياً، وتبقى السجلات المالية وسجل التدقيق. الحسابات الإدارية والمالية والرسمية مح | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 684 | عبارة التأكيد (${…}) | admin | سمة JSX (ديناميكي) | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 692 | السبب (يُسجَّل في التدقيق) | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 693 | سبب الحذف | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 700 | تأكيد الحذف النهائي | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 728 | بيانات المستخدم | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 731 | جارٍ قراءة البيانات المسموحة… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 732 | رفض الخادم عرض البيانات: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 758 | موقوف ذاتياً | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 762 | الأساسية | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 763 | الاسم الكامل | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 764 | اسم المستخدم | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 765 | البريد | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 766 | الهاتف | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 767 | تاريخ الميلاد | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 768 | تاريخ الإنشاء | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 771 | الموقع والشبكة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 772 | الدولة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 773 | المدينة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 774 | الموقع التقريبي | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 775 | عناوين IP المسجلة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 777 | آخر اتصال | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 782 | الجهاز | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 783 | حالة التوثيق | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 783 | موثّق | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 783 | غير موثّق | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 785 | الأجهزة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 785 | لا أجهزة مسجّلة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 790 | جهاز ${…} | admin | سمة JSX (ديناميكي) | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 794 | معرّف: ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 794 | معرّف الجهاز غير متاح | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 795 | آخر ظهور: ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 796 | ملغى | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 796 | نشط | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 803 | وسام الوردة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 805 | الحالة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 808 | جارٍ التحقق من الخادم… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 810 | مملوك | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 811 | غير مملوك | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 816 | الموضع | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 817 | — الحجم ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 820 | ملاحظة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 830 | سحب الوردة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 830 | منح وردة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 833 | المنح والسحب إجراءان خادميان بصلاحية admin.users.manage، ويُسجَّلان في سجل التدقيق. حالة الوسام لا تُعدَّل من الواجهة مباشرة، وصاحب الحساب يحدّد الموضع والحجم و | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 839 | حالة التعطيل | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 842 | الحالة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 842 | تعطيل فعّال | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 842 | تعطيل فعّال | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 843 | السبب | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 844 | المدة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 845 | بدأ في | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 849 | الحالة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 849 | انتهت مدة التعطيل | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 851 | الحالة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 851 | لا تعطيل فعّال | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 857 | سبب إعادة التفعيل | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 858 | سبب إعادة التفعيل | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 861 | إعادة تفعيل الحساب | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AccountsSection.tsx | 868 | لا تُعرض كلمة مرور ولا رمز جلسة ولا مفتاح جهاز. الإجراءات المتاحة في هذه النافذة خادمية ومسجّلة. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AdsSection.tsx | 25 | إعلانات الواجهة الرئيسية | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AdsSection.tsx | 26 | إعلانات الريلز (Reels) | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AdsSection.tsx | 27 | إعلانات القصة (Stories) | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AdsSection.tsx | 103 | آخر تحديث: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AdsSection.tsx | 103 | غير متاح | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AdsSection.tsx | 106 | جارٍ القراءة… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AdsSection.tsx | 106 | إعادة القراءة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AdsSection.tsx | 110 | جارٍ قراءة إعدادات الإعلانات من الخادم… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AdsSection.tsx | 111 | رفض الخادم العملية: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AdsSection.tsx | 114 | التحكم العام | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AdsSection.tsx | 119 | تشغيل الإعلانات العامة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AdsSection.tsx | 122 | تشغيل الإعلانات العامة | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AdsSection.tsx | 141 | تشغيل إعلانات ${…} | admin | سمة JSX (ديناميكي) | الملف غير محوَّل |
| features/admin-panel/components/console/AdsSection.tsx | 144 | تشغيل إعلانات الموضع | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AdsSection.tsx | 149 | أقصى عدد إعلانات لكل مستخدم يومياً (من 0 إلى 50) | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AdsSection.tsx | 167 | إدراج إعلان بعد عدد العناصر (من 1 إلى 50) | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AdsSection.tsx | 185 | أقل فاصل بين إعلانين بالعناصر (من 1 إلى 50) | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AdsSection.tsx | 206 | جارٍ الحفظ… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AdsSection.tsx | 206 | حفظ إعدادات الإعلانات | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AdsSection.tsx | 210 | حُفظت الإعدادات وأُعيدت قراءتها من الخادم: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AdsSection.tsx | 213 | لا إعدادات مقروءة. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AppealImageViewer.tsx | 54 | عرض الصورة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AppealImageViewer.tsx | 59 | عرض الصورة | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AppealImageViewer.tsx | 65 | تصغير الصورة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AppealImageViewer.tsx | 75 | تكبير الصورة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AppealImageViewer.tsx | 85 | إغلاق الصورة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AppealImageViewer.tsx | 105 | مرفق الطعن | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 184 | تم حفظ الرد في محادثة الطعن وسُجّل في التدقيق. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 204 | تم قبول الطعن وإلغاء التعطيل (قرار خادمي مسجّل). | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 205 | تم رفض الطعن (قرار خادمي مسجّل). | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 225 | بحث باسم المستخدم أو الاسم الكامل | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 226 | بحث الطعون | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 232 | } طعن — المفتوح في هذه الصفحة ${ | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 233 | جارٍ عدّ الطعون… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 237 | تحديث | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 241 | تعذّر تحميل الطعون: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 242 | جارٍ تحميل الطعون… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 245 | لا طعون مطابقة. القرار والرسائل تُقرأ من قاعدة البيانات وحدها. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 290 | سبب الحظر: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 290 | غير مسجّل | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 292 | الطعن: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 294 | آخر رسالة: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 296 | لا رسائل مسؤول بعد | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 299 | أُرسل في | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 300 | رسالة | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 325 | محادثة الطعن | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 328 | جارٍ قراءة المحادثة من الخادم… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 330 | رفض الخادم فتح المحادثة: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 355 | صاحب الطعن — | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 364 | لا مرفق لهذا الطعن. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 383 | جارٍ تجهيز العرض… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 391 | تعذّر عرض المرفق: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 399 | مسؤول | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 407 | لا ردود من المسؤول بعد. الرد الأول يُحفظ في محادثة الطعن ويُسجّل في التدقيق. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 415 | رد المسؤول على الطعن | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 416 | رد المسؤول | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 424 | إرسال الرد وحفظه | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 429 | ملاحظة القرار (إلزامية للرفض) | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 430 | ملاحظة القرار | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 432 | ملاحظة القرار إلزامية عند رفض الطعن، وتُعرض للمستخدم كسبب القرار. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 436 | الطعن محسوم ( | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 436 | ): لا يُقبل قرار جديد. القرار محفوظ في قاعدة البيانات مع وقته وهوية المسؤول. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 454 | قبول وفك الحظر | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 463 | رفض الطعن | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AppealsSection.tsx | 469 | الطعن يخص تعطيلاً واحداً. القبول يعيد التفعيل من الخادم، والرفض يُبقي التعطيل. كل قرار يُسجّل في سجل التدقيق مع هوية المسؤول ووقت القرار. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AuditSection.tsx | 40 | بدون اسم | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AuditSection.tsx | 42 | معرّف ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/components/console/AuditSection.tsx | 42 | بلا هدف | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AuditSection.tsx | 90 | بحث في الفعل أو السبب أو اسم المنفّذ أو الهدف | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AuditSection.tsx | 91 | بحث سجلات التدقيق | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AuditSection.tsx | 98 | فلاتر سجل التدقيق | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AuditSection.tsx | 103 | } سجل` | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AuditSection.tsx | 103 | جارٍ تحميل السجل… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AuditSection.tsx | 107 | تحديث | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AuditSection.tsx | 113 | لا تملك صلاحية قراءة السجل ( | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AuditSection.tsx | 117 | تعذّر تحميل السجل: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AuditSection.tsx | 118 | جارٍ تحميل السجل… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AuditSection.tsx | 119 | لا سجلات مطابقة. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AuditSection.tsx | 132 | المنفّذ: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AuditSection.tsx | 151 | — الهدف: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AuditSection.tsx | 173 | السبب: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AuditSection.tsx | 173 | غير مسجّل | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AuditSection.tsx | 173 | — النتيجة: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AuditSection.tsx | 176 | الفعل الخام: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AuditSection.tsx | 177 | — إجراء حساس | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AuditSection.tsx | 181 | المرجع: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/AuditSection.tsx | 181 | غير محدد | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/AuditSection.tsx | 198 | السجل للقراءة فقط: لا تعديل ولا حذف من الواجهة، وكل فتح لبيانات حساسة يُضيف سجلاً جديداً. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ConsoleShell.tsx | 81 | عدد الحسابات | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ConsoleShell.tsx | 83 | طعون مفتوحة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ConsoleShell.tsx | 85 | ترويج نشط | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ConsoleShell.tsx | 87 | بلاغات معلّقة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ConsoleShell.tsx | 89 | حسابات مرتبطة ببلاغات | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ConsoleShell.tsx | 91 | لا عدّاد | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ConsoleShell.tsx | 93 | سجلات التدقيق | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ConsoleShell.tsx | 95 | أجهزة نشطة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ConsoleShell.tsx | 97 | لا عدّاد | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ConsoleShell.tsx | 99 | لا عدّاد | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ConsoleShell.tsx | 101 | لا عدّاد | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ConsoleShell.tsx | 103 | عدد | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ConsoleShell.tsx | 206 | رجوع إلى أقسام الإدارة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ConsoleShell.tsx | 212 | قسم | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ConsoleShell.tsx | 216 | إغلاق لوحة الإدارة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ConsoleShell.tsx | 243 | لا تملك صلاحية هذا القسم ( | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ConsoleShell.tsx | 243 | غير محددة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ConsoleShell.tsx | 243 | ). الحماية خادمياً: كل دالة ترفض بلا الصلاحية. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ConsoleShell.tsx | 256 | الإدارة | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ConsoleShell.tsx | 260 | إغلاق لوحة الإدارة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ConsoleShell.tsx | 269 | تعذّر تحميل الأعداد الحقيقية: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ConsoleShell.tsx | 291 | بلا صلاحية | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ConsoleShell.tsx | 305 | جلستك الحالية: حساب إداري معتمد | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ConsoleShell.tsx | 306 | جلستك الحالية: حساب مُنح صلاحيات إدارية فردية | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ConsoleShell.tsx | 307 | صلاحية فعلية. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ConsoleShell.tsx | 312 | الأعداد من قاعدة البيانات، وكل إجراء يتحقق خادمياً ويُسجَّل في سجل التدقيق. ما لا مصدر له (التوثيق، الدولة، عنوان IP، مراجعة الرسائل، الحذف النهائي) يُعرض معطّل | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 52 | المنشورات | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 53 | سجل الترويج | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 140 | إلغاء الترويج | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 155 | تم تسجيل الترويج بمدة محددة وسُجّل في سجل التدقيق. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 167 | إلغاء الترويج | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 168 | تم إلغاء الترويج وسُجّل في سجل التدقيق. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 185 | بحث بنص المنشور أو صاحبه | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 186 | بحث المنشورات | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 193 | تبويب المحتوى والتوصية | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 200 | } منشور` | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 200 | جارٍ تحميل المنشورات… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 204 | تحديث | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 208 | تعذّر تحميل المنشورات: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 209 | جارٍ تحميل المنشورات… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 211 | لا منشورات مطابقة. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 243 | منشور بلا نص | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 251 | توصية: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 251 | — الأولوية | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 254 | المسؤول | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 255 | — السبب: ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 258 | لا توصية فعّالة الآن. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 265 | خيارات التوصية لـ${…} | admin | سمة JSX (ديناميكي) | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 281 | الترويج إشارة ترتيب محددة المدة فقط — لا زيادة مصطنعة في المشاهدات أو الإعجابات. يُختار المنشور من القائمة مباشرة، ويتحقق الخادم من الصلاحية والمدة. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 289 | } سجل ترويج` | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 289 | جارٍ تحميل السجل… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 293 | تحديث | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 297 | تعذّر تحميل سجل الترويج: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 298 | جارٍ تحميل السجل… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 300 | لا ترويج مسجّل بعد. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 310 | منشور ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 313 | المسؤول: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 313 | — الأولوية | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 317 | بدأ | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 320 | السبب: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 320 | غير مسجّل | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 322 | صاحب المنشور: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 336 | السجل للقراءة فقط: كل صف يحمل المسؤول والنافذة الزمنية والسبب والحالة. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 350 | خيارات الترويج | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 359 | ترويج المنشور | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 367 | إلغاء الترويج | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 375 | ترويج منشور — ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 379 | ترويج منشور — ${…} | admin | JSX (ديناميكي) | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 381 | ترويج منشور | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 384 | المنشور مختار من القائمة مباشرة؛ لا يُدخل معرّفه يدوياً. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 385 | السبب | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 386 | سبب الترويج | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 388 | الأولوية (0..100) | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 391 | المدة بالساعات (إلزامية وموجبة) | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 405 | تنفيذ الترويج | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 414 | إلغاء الترويج — ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 418 | إلغاء الترويج — ${…} | admin | JSX (ديناميكي) | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 420 | إلغاء الترويج | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 423 | السبب | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 424 | سبب الإلغاء | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ContentSection.tsx | 432 | تأكيد الإلغاء | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 25 | غير متاح | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 32 | قيد الانتظار ${…} — قيد المعالجة ${…} — مُرسل ${…} — فشل ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 32 | } — قيد المعالجة ${ | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 32 | } — مُرسل ${ | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 32 | } — فشل ${ | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 67 | آخر فحص: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 67 | لم يُشغّل بعد | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 71 | جارٍ الفحص… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 71 | تشغيل فحص شامل | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 75 | جارٍ قراءة حالة النظام من الخادم… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 76 | رفض الخادم الفحص: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 82 | اتصال قاعدة البيانات | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 84 | متصل | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 88 | الأجهزة النشطة | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 94 | جلسات إدارية في الدقيقة الأخيرة | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 100 | قائمة إرسال الإشعارات | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 108 | حالة الإرسال | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 111 | خدمة الإرسال: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 111 | } إرسال فشل مسجّل` | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 111 | لا فشل مسجّل | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 111 | — آخر خطأ: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 112 | لا خطأ مسجّل | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 115 | آخر سجل تدقيق: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 115 | لا سجل بعد | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 115 | — وقت الفحص من الخادم: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 121 | الحالة المعلنة من الخادم | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 124 | مراجعة الرسائل: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 124 | مفعّلة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 124 | معطّلة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 127 | الحذف النهائي: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 127 | مفعّل | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 127 | معطّل | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 130 | التفويض: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 130 | مفعّل | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 130 | معطّل | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 138 | فتح أداة فحص الإشعارات التفصيلية | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 142 | لا تُعرض هنا أي مفاتيح Firebase ولا أسرار الإرسال. نجاح الإدراج في قائمة الانتظار ليس نجاح إرسال: الحالة أعلاه من الجدول وحده. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 148 | لا نتائج فحص. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/DiagnosticsSection.tsx | 150 | وقت تشغيل الفحص في هذه الجلسة: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 39 | نتيجة خادم غير صالحة. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 39 | تعذّر تحميل إعداد الرقم التأسيسي. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 43 | تعذّر تحميل إعداد الرقم التأسيسي. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 62 | تم تشغيل الرقم التأسيسي. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 62 | تم إيقاف الرقم التأسيسي. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 64 | نتيجة خادم غير صالحة. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 64 | تعذّر تغيير إعداد الرقم التأسيسي. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 67 | تعذّر تغيير إعداد الرقم التأسيسي. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 74 | جارٍ تحميل الإعداد… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 77 | تعذّر تحميل حالة الرقم التأسيسي: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 85 | إعادة المحاولة | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 92 | تفعيل منح الأرقام التأسيسية | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 94 | تفعيل منح الأرقام التأسيسية | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 98 | تفعيل منح الأرقام التأسيسية | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 104 | الحالة: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 104 | مفعّل | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 104 | مطفأ | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 104 | — آخر رقم تم تخصيصه: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 105 | — العداد الحالي: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/FounderNumbersSection.tsx | 106 | . إيقاف الميزة لا يصفر العداد ولا يغيّر الأرقام المخصصة، وتشغيلها يمنح الأرقام للحسابات الجديدة فقط. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 51 | محتوى مزعج | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 52 | تحرش أو إساءة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 53 | خطاب كراهية | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 54 | حساب مزيّف | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 55 | أخرى | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 114 | سبب المراجعة إلزامي قبل أي محتوى. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 146 | المبلّغ | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 147 | صاحب الرسالة المبلّغ عنها | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 154 | المراجعة مرتبطة ببلاغات الرسائل فقط: لا قائمة محادثات، ولا بحث بأسماء يفتح رسائل، ولا اختيار محادثة من دون بلاغ مؤهل. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 159 | الحالة من الخادم: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 159 | مفعّلة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 159 | معطّلة (enabled = false) | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 165 | بحث باسم المبلّغ أو صاحب الرسالة المبلّغ عنها | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 166 | بحث بلاغات الرسائل | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 172 | } بلاغ رسالة` | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 173 | جارٍ تحميل البلاغات… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 177 | تحديث | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 181 | تعذّر تحميل البلاغات: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 182 | جارٍ تحميل بلاغات الرسائل… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 184 | لا بلاغات رسائل معلّقة. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 195 | بلاغ # | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 216 | المبلّغ | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 248 | — رسالة ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 248 | — بلا رسالة مرجعية | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 251 | معلّق | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 251 | قيد المراجعة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 253 | فتح المراجعة | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 267 | مراجعة بلاغ رسالة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 279 | البلاغ | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 280 | رقم البلاغ | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 281 | الرسالة المرجعية | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 281 | غير متوفرة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 283 | المبلّغ | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 289 | صاحب الرسالة المبلّغ عنها | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 294 | نوع البلاغ | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 295 | التفاصيل | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 296 | الحالة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 296 | معلّق | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 296 | قيد المراجعة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 297 | التاريخ | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 301 | السياق المحدود | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 302 | رقم البلاغ | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 303 | الرسالة المبلّغ عنها | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 304 | السبب المسجّل | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 305 | تنتهي الجلسة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 307 | عدد الرسائل | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 308 | } رسالة (25 كحد أقصى)` | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 311 | السياق من المحادثة نفسها وبين الطرفين نفسهما فقط، بالترتيب الزمني. لا تُحفظ نسخة من الرسائل في المتصفح، والجلسة تُغلق عند الانتهاء أو انتهاء المنحة. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 321 | طرف المحادثة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 321 | — الرسالة المبلّغ عنها | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 325 | طرف المحادثة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 326 | — الرسالة المبلّغ عنها | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 334 | مبلّغ عنها | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 340 | إغلاق جلسة المراجعة | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 344 | سبب المراجعة (إلزامي، يُسجَّل قبل عرض أي محتوى) | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 348 | سبب فتح مراجعة هذه الرسالة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 362 | فتح المراجعة وتسجيل الوصول | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/MessagesReviewSection.tsx | 367 | لا أزرار لتصفح محادثات أخرى ولا لفتح رسائل من دون بلاغ. الرفض يُسجَّل في سجل المراجعة والتدقيق دون أي محتوى، ولا يمكن تجاوزه من الواجهة. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 35 | جديد | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 36 | قيد المراجعة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 37 | محلول | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 38 | مرفوض | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 43 | غير متاح | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 125 | لا تملك صلاحية بلاغات المشاكل ( | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 125 | قراءة بلاغات المشاكل | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 125 | ). الحماية خادمية: دالتا الجلب والتفاصيل ترفضان بلا الصلاحية حتى عبر استدعاء API مباشرة. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 138 | ابحث في وصف المشكلة أو اسم صاحبها... | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 141 | تحديث | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 145 | جارٍ تحميل بلاغات المشاكل... | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 146 | تعذّر تحميل البلاغات: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 149 | لا بلاغات مشاكل مطابقة الآن. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 190 | غير متاح | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 205 | بلاغ مشكلة · الصفحة | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 206 | من | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 212 | تفاصيل بلاغ المشكلة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 221 | البلاغ | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 222 | الوصف | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 223 | الحالة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 224 | تاريخ الإرسال | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 225 | معرّف البلاغ | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 228 | صاحب البلاغ | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 229 | الاسم | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 230 | معرّف الحساب | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 230 | غير متاح | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 233 | الصورة المرفقة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 235 | الصورة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 235 | أُرسل البلاغ دون صورة. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 237 | الصورة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 237 | جارٍ تجهيز رابط الصورة... | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 239 | الصورة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 241 | الصورة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 241 | رابط موقّع قصير (أدناه). | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 249 | صورة بلاغ المشكلة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ProblemReportsSection.tsx | 255 | الصورة تُقرأ برابط موقّع قصير؛ الحاوية خاصة، ولا تُخدم الصورة برابط عام. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 71 | قيد المراجعة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 72 | المحسومة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 79 | قُبل البلاغ وحُذف المحتوى الهدف وحده، والقرار محفوظ في التدقيق. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 80 | قُبل البلاغ وعُطّل الحساب الهدف عبر المسار المعتمد، والقرار محفوظ في التدقيق. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 81 | رُفض البلاغ بلا أي تغيير على المحتوى أو الحساب، والقرار محفوظ في التدقيق. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 86 | غير متاح | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 93 | مسجّل في البلاغ | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 94 | صاحب المحتوى (علاقة موثوقة) | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 95 | غير مُتحقَّق (المنشور المرتبط غير موجود) | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 96 | متعارض (لا يُخمَّن حساب بديل) | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 97 | غير متاح | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 210 | بحث بالسبب أو اسم المُبلِّغ أو الهدف | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 211 | بحث البلاغات | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 218 | حالة البلاغات | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 224 | } بلاغ ${ | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 224 | قيد المراجعة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 224 | محسوم | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 225 | جارٍ تحميل البلاغات… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 229 | تحديث | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 235 | لا تملك صلاحية مراجعة البلاغات ( | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 239 | تعذّر تحميل البلاغات: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 240 | جارٍ تحميل البلاغات… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 242 | لا بلاغات في هذه الحالة. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 273 | النوع: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 276 | الهدف: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 296 | غير متاح (لا علاقة موثوقة) | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 298 | السبب: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 314 | بلاغ ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 314 | بلاغ | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 322 | تفاصيل البلاغ | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 323 | المصدر | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 324 | النوع | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 325 | المعرّف الأصلي | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 326 | السبب | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 327 | التفاصيل | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 327 | لا تفاصيل إضافية | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 328 | الحالة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 329 | التاريخ والوقت | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 331 | حُسم في | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 332 | لم يُحسم بعد | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 335 | القرار | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 336 | لا قرار بعد | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 340 | جارٍ تحميل تفاصيل البلاغ… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 341 | تعذّرت تفاصيل البلاغ: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 343 | الأطراف | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 344 | المُبلِّغ | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 346 | الحساب الهدف | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 354 | مصدر الهدف | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 361 | روابط الملفات (بصلاحية القراءة نفسها): | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 365 | ملف المُبلِّغ | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 371 | ملف الحساب الهدف | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 378 | معاينة المحتوى | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 381 | النوع | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 382 | النص | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 383 | التعليق | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 384 | الوسائط | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 386 | عدد الوسائط | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 389 | الوجهة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 392 | الرؤية | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 395 | اسم المستخدم | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 400 | المحتوى | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 404 | لا معاينة متاحة لهذا النوع من البلاغات | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 433 | سجل القرارات | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 439 | منفّذ | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 439 | مرفوض | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 440 | بلا سبب | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 447 | السجل | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 447 | لا قرار سابق مسجّل لهذا البلاغ | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 451 | الإسناد | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 453 | المسؤول المكلّف | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 455 | } (جلستك الحالية)` | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 455 | لا جلسة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 459 | يُسجَّل مع القرار | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 460 | هوية المنفّذ ووقت التنفيذ ونتيجته في الخادم | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 465 | سبب القرار (إلزامي، يُحفظ في التدقيق) | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 469 | سبب القبول أو التعطيل أو الرفض | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 476 | قرارات بلاغات التعليقات غير مدعومة في هذه الشاشة بعد: يبقى البلاغ معلّقاً ولا يتغيّر أي قرار ولا أي حساب. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 477 | البلاغ محسوم: لا قرار ثانٍ. القرار يُنفَّذ من الخادم مرة واحدة فقط للبلاغ المعلّق. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 495 | قبول البلاغ وحذف المحتوى الهدف | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 504 | قبول البلاغ وتعطيل الحساب الهدف (7 أيام) | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 513 | رفض البلاغ بلا أي أثر | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ReportsSection.tsx | 519 | لا يُحذف إلا المحتوى الهدف نفسه ولا يُعطّل إلا الحساب الهدف عبر المسار المعتمد: الحذف والتعطيل يحدثان في الخادم وحده، والنتيجة تُسجَّل في التدقيق. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 59 | تعديل صلاحيات فردية من لوحة الإدارة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 161 | تم منح الأنيميشن خادمياً وأُضيف السجل إلى التدقيق. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 162 | تم سحب الأنيميشن خادمياً وأُضيف السجل إلى التدقيق. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 164 | رفض الخادم العملية: ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 168 | فشل تنفيذ العملية: ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 168 | خطأ غير متوقع | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 202 | لا تغيير لحفظه: الحالة المعروضة هي حالة الخادم. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 230 | رفض الخادم حفظ الصلاحيات: ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 231 | تم تحديث الصلاحيات خادمياً وأُضيف السجل إلى التدقيق. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 261 | الحسابات الإدارية | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 265 | بحث في كل الحسابات المسجّلة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 266 | بحث الحسابات المسجّلة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 273 | } حساب مسجّل` | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 274 | جارٍ تحميل الحسابات… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 278 | تحديث | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 282 | تعذّر تحميل الحسابات: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 283 | جارٍ تحميل الحسابات المسجّلة… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 286 | لا حسابات مطابقة. البحث يشمل كل الحسابات المسجّلة لا الإدارية وحدها. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 324 | حساب مسجّل بلا ملف شخصي | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 327 | صلاحية فعلية | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 328 | — حساب معتمد محمي | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 336 | أقسام صلاحيات ${…} | admin | سمة JSX (ديناميكي) | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 366 | أقسام الصلاحيات | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 372 | أقسام الصلاحيات في النظام. اختر قسماً لعرض صلاحياته الفردية ومنحها أو سحبها. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 387 | استحقاق مستقل — لا يمنح أي صلاحية إدارية | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 393 | من | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 393 | ممنوحة | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 394 | — لا تُمنح من اللوحة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 420 | الصلاحيات | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 438 | كل الأقسام | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 442 | — الصلاحيات المعروضة هي ما يحسبه الخادم (`_aani_admin_effective_permissions`). كل صلاحية مستقلة: منح واحدة لا يمسّ الأخرى. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 448 | هذا حساب معتمد محمي: لا تُمنح صلاحياته ولا تُسحب من اللوحة، ويرفض الخادم أي تعديل. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 455 | صلاحيات الخزينة محصورة في الحساب المالي المعتمد ولا تُمنح من اللوحة؛ تُعرض هنا لتغطية كل أقسام النظام فقط. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 456 | إدارة الأدوار لا تُفوَّض: يملكها الحساب الإداري المعتمد افتراضاً ولا تُمنح لغيره، وتُعرض هنا للتوضيح فقط. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 463 | استحقاق مستقل تماماً عن صلاحيات admin.*: جدول مستقل ودوال خادمية مستقلة. منحه لا يمنح الحساب أي صلاحية إدارية، وسحبه لا يمسّ أي صلاحية. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 468 | هذا حساب معتمد محمي: تُمنح استحقاقاته وتُسحب بالخادم وحده. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 476 | منح الأنيميشن | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 482 | منح الأنيميشن | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 485 | جارٍ قراءة حالة الاستحقاق من الخادم… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 487 | الأنيميشن ممنوح لهذا الحساب. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 488 | الأنيميشن غير ممنوح: الواجهة الأصلية بلا حركة. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 493 | سبب التعديل المحفوظ في السجل: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 516 | صلاحية من الكتالوج المعتمد. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 519 | ممنوحة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 519 | غير ممنوحة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 527 | حفظ الصلاحيات | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/RolesSection.tsx | 532 | سبب التعديل المحفوظ في السجل: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 120 | لا يوجد رابط معاينة لهذا الصوت. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 138 | تعذّر تشغيل معاينة الصوت. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 148 | تعذّر تشغيل معاينة الصوت. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 154 | تعذّر تشغيل معاينة الصوت. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 183 | أدخل اسماً للصوت. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 187 | الاسم طويل جداً؛ الحد الأقصى ${…} حرفاً. | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 187 | } حرفاً.` | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 210 | تم تغيير اسم الصوت إلى «${…}». | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 236 | الصوت «${…}» محذوف مسبقاً، والقائمة محدّثة من الخادم. | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 236 | }» محذوف مسبقاً، والقائمة محدّثة من الخادم.` | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 237 | تم حذف الصوت «${…}» من المكتبة، وبقيت المنشورات والقصص المرتبطة. | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 237 | }» من المكتبة، وبقيت المنشورات والقصص المرتبطة.` | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 246 | لا تملك صلاحية مكتبة الأصوات (admin.content.moderate). الحماية خادمية: دوال القائمة وتغيير الاسم والحذف ترفض بلا الصلاحية حتى عبر استدعاء API مباشرة. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 262 | ابحث بعنوان الصوت أو اسم صاحبه... | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 263 | بحث مكتبة الأصوات | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 267 | تحديث | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 271 | جارٍ تحميل مكتبة الأصوات... | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 272 | تعذّر تحميل الأصوات: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 277 | لا أصوات مطابقة. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 285 | بدون صاحب | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 302 | صاحب الصوت: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 311 | إيقاف معاينة الصوت ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 311 | معاينة الصوت ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 322 | خيارات الصوت ${…} | admin | سمة JSX (ديناميكي) | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 339 | صوت · الصفحة | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 344 | خيارات الصوت | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 354 | عرض الملف الشخصي | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 362 | تغيير الاسم | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 370 | حذف الصوت | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 376 | تغيير اسم الصوت | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 381 | اسم الصوت الحالي | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 396 | الحد الأقصى | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 396 | حرفاً. لا يتغيّر صاحب الصوت أو روابطه أو ملفاته. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 415 | جارٍ الحفظ… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 415 | حفظ الاسم | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 423 | إلغاء | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 430 | هل تريد حذف هذا الصوت من المكتبة؟ «${…}» لن تُحذف المنشورات أو القصص المرتبطة. | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 430 | }» لن تُحذف المنشورات أو القصص المرتبطة.` | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 431 | حذف الصوت | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/SoundLibrarySection.tsx | 443 | تعديل الاسم والحذف إداريان آمنان عبر الخادم: يتحققان من صلاحية المحتوى ويسجّلان سجل التدقيق، والحذف يمسح الربط من المنشورات والقصص دون حذفها ودون حذف ملفات الوس | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 37 | اليوزرات | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 38 | إدارة اليوزرات المحجوزة والمميزة ومنحها للمستخدمين. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 78 | إجمالي الأسماء: ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 79 | الممنوحة: ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 80 | المتاحة للمنح: ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 84 | تعذّر النسخ على هذا الجهاز. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 89 | تم نسخ ملخص القسم. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 91 | تعذّر النسخ على هذا الجهاز. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 109 | تم حجز اليوزر @${…} بنجاح. | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 109 | } بنجاح.` | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 113 | رفض الخادم: ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 157 | أدخل اسم المستخدم الحالي للبحث. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 183 | تم منح اليوزر @${…} للحساب @${…}. | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 183 | } للحساب @${ | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 184 | اليوزر @${…} ممنوح للحساب @${…} بالفعل. | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 184 | } ممنوح للحساب @${ | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 184 | } بالفعل.` | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 205 | نسخ الكود | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 211 | تعذّر تحميل أسماء اليوزرات من الخادم: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 226 | إجمالي الأسماء | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 232 | الممنوحة | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 238 | المتاحة للمنح | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 247 | حجز يوزر جديد | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 249 | أضف يوزراً جديداً لحجزه ومنع المستخدمين من استخدامه مستقبلاً. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 261 | اسم المستخدم | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 263 | اسم المستخدم المراد حجزه | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 273 | جارٍ الحجز… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 273 | حجز اليوزر | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 289 | لا توجد أسماء مميزة معروضة الآن. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 300 | المالك الحالي: @ | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 307 | اليوزر ممنوح | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 316 | منح | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 326 | القائمة من الخادم وحده: 36 اسماً مميزاً مرتبة a-z ثم 0-9، والعدّادات مستقلة عن الحجوزات اليدوية. المنح والحجز يتحققان خادمياً (admin.users.manage) ويُسجَّلان في | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 334 | منح اليوزر @${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 334 | منح يوزر | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 340 | ابحث باسم المستخدم الحالي للحساب المستهدف، ثم اختره لتأكيد المنح. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 355 | اسم المستخدم الحالي | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 356 | بحث عن حساب باسم المستخدم | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 364 | جارٍ البحث… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 364 | بحث | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 372 | لا حسابات مطابقة بهذا اسم المستخدم. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 389 | اختيار | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 402 | سيُمنح اليوزر @ | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 402 | للحساب @ | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 414 | جارٍ المنح… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 414 | تأكيد المنح | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/UsernamesSection.tsx | 424 | رجوع | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ui.tsx | 127 | بحث | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ui.tsx | 146 | مسح البحث | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ui.tsx | 227 | السابق | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ui.tsx | 235 | صفحة | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ui.tsx | 235 | من | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ui.tsx | 238 | التالي | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ui.tsx | 345 | إغلاق | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ui.tsx | 393 | رجوع | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ui.tsx | 498 | جارٍ التنفيذ… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ui.tsx | 516 | إلغاء | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/console/ui.tsx | 558 | جارٍ التحميل… | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ui.tsx | 588 | رفض الخادم: ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/components/console/ui.tsx | 588 | سبب غير معلن | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/console/ui.tsx | 592 | فشل الطلب: ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/components/console/ui.tsx | 592 | خطأ غير متوقع | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionAppealForm.tsx | 138 | رجوع | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionAppealForm.tsx | 141 | طلب مراجعة القرار | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionAppealForm.tsx | 143 | اشرح بإيجاز سبب اعتقادك بأن تعليق الحساب كان غير صحيح. سيقوم فريقنا بمراجعة طلبك. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionAppealForm.tsx | 147 | سبب الاعتراض | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionAppealForm.tsx | 153 | اكتب تفاصيل اعتراضك هنا بوضوح... | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionAppealForm.tsx | 178 | مستندات أو لقطات شاشة داعمة | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionAppealForm.tsx | 211 | جارٍ تجهيز الصورة... | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionAppealForm.tsx | 213 | يُضغط الملف ويُفحص قبل الإرسال. قد يستغرق لحظات. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionAppealForm.tsx | 222 | إزالة الملف | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionAppealForm.tsx | 233 | معاينة الصورة | admin | سمة JSX | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionAppealForm.tsx | 265 | أضف صورة | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionAppealForm.tsx | 290 | إلغاء | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionAppealForm.tsx | 299 | جارٍ الإرسال... | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionAppealForm.tsx | 299 | جارٍ التجهيز... | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionAppealForm.tsx | 299 | إرسال الطلب | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionIdentity.tsx | 40 | حسابك | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionPendingPage.tsx | 27 | قيد المراجعة | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionPendingPage.tsx | 30 | تم استلام طلب المراجعة | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionPendingPage.tsx | 32 | يقوم فريقنا حالياً بمراجعة طلبك. ستظهر النتيجة هنا فور صدور القرار. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionPendingPage.tsx | 35 | لا يمكنك إرسال طلب مراجعة جديد حتى يتم البت في الطلب الحالي. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionPendingPage.tsx | 39 | أُرسل في | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionPendingPage.tsx | 40 | قيد المراجعة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionResultPage.tsx | 41 | مرفوض | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionResultPage.tsx | 41 | مقبول | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionResultPage.tsx | 65 | يوجد تعطيل آخر فعّال على الحساب؛ يُرفع بقرار مستقل. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionResultPage.tsx | 71 | يستمر تعطيل حسابك بعد مراجعة الطلب. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionResultPage.tsx | 78 | تحديث الحالة | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionResultPage.tsx | 84 | تسجيل الخروج | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionStatusPage.tsx | 33 | ينتهي تعطيل حسابك في ${…}. | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionStatusPage.tsx | 34 | لا توجد مهلة مضمونة لمراجعة الطلب؛ يُراجع فريق الإدارة الطلبات يدوياً. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionStatusPage.tsx | 40 | تم تعليق حسابك | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionStatusPage.tsx | 43 | تم تعليق حسابك بسبب: | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionStatusPage.tsx | 44 | لم يُسجَّل سبب نصّي لهذا التعطيل. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionStatusPage.tsx | 45 | وفق | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionStatusPage.tsx | 47 | شروط الاستخدام | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionStatusPage.tsx | 49 | وإرشادات المجتمع. لا يمكن للآخرين رؤية ملفك الشخصي أو التفاعل معه في الوقت الحالي. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionStatusPage.tsx | 53 | إذا كنت تعتقد أن هذا الإجراء تم عن طريق الخطأ، يمكنك طلب مراجعة القرار. | admin | JSX | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionStatusPage.tsx | 65 | طلبك قيد المراجعة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionStatusPage.tsx | 65 | طلب مراجعة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/components/suspension/SuspensionStatusPage.tsx | 69 | تسجيل الخروج | admin | JSX | الملف غير محوَّل |
| features/admin-panel/console/appealAttachmentDisplay.ts | 48 | عرض الصورة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/appealAttachmentDisplay.ts | 48 | عرض المرفق | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/appealAttachmentDisplay.ts | 57 | مرفق | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 25 | غير متاح | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 58 | دائم | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 59 | مؤقت حتى ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 65 | الكل | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 66 | الحظر والتعطيل | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 67 | الصلاحيات | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 68 | الترويج | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 73 | لا يوجد عمود توثيق في مخطط قاعدة البيانات، فلا تُعرض شارة توثيق غير حقيقية. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 76 | لا يوجد حقل دولة في مخطط الملفات. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 79 | لا يُجمع عنوان IP ولا بصمة جهاز من المتصفح، ولا يوجد جدول سجلات اتصال. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 83 | الحذف النهائي معطّل: لا توجد سياسة احتفاظ/حذف معتمدة من الخادم. لا يُحذف أي حساب أو بياناته من الواجهة. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 87 | المنح والسحب الفرديان مفعّلان خادمياً: تُمنح صلاحيات المجتمع وحدها، ولا تُمنح المالية ولا الرسمية ولا إدارة الأدوار، ولا تُمس الحسابات المعتمدة الثلاثة، وكل تغي | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 91 | مراجعة الرسائل مقيّدة ببلاغ رسالة حقيقي: لا قائمة محادثات ولا بحث يفتح رسائل، ولا فتح بلا بلاغ مؤهل، ولا فتح بطعن وحده. كل فتح يكتب سبباً ويُسجَّل قبل عرض المحت | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 97 | حساب إداري | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 99 | حساب مالي | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 101 | حساب رسمي | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 104 | حساب عادي | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 112 | طعن جديد | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 114 | قيد المراجعة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 116 | مقبول — ألغي الحظر | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 118 | مرفوض | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 120 | غير محدد | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 128 | نشط | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 130 | ملغى | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 132 | غير محدد | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 142 | ملغى | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 143 | بلا نهاية محددة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 146 | منتهٍ | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 147 | نشط حتى ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 154 | قصة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 156 | ريل | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 158 | حساب | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 160 | تعليق | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 162 | منشور | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 170 | بلاغ قصة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 172 | بلاغ حساب | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 174 | بلاغ تعليق | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 176 | بلاغ منشور | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 178 | مصدر غير محدد | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 186 | حذف المحتوى الهدف | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 188 | تعطيل الحساب الهدف | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 190 | رفض البلاغ | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 192 | غير محدد | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 198 | هدف البلاغ يخالف صاحب المحتوى؛ لا يُخمَّن حساب بديل. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 200 | المنشور المرتبط غير موجود؛ لا يمكن التحقق من ملكية الهدف، فلا يُعرض حساب ولا يُعطّل. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 202 | لا علاقة موثوقة تربط البلاغ بحساب هدف؛ البيانات غير متاحة. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 209 | قيد المراجعة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 211 | تم الحسم | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 213 | مرفوض | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 215 | غير محدد | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 221 | منفّذ | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 221 | مرفوض | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 226 | عرض بيانات مستخدم | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 227 | تعطيل حساب | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 228 | إعادة تفعيل حساب | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 229 | حذف نهائي مرفوض | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 230 | تقديم طعن | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 231 | فتح محادثة طعن | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 232 | رد على طعن | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 233 | حسم طعن | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 234 | ترويج منشور | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 235 | إلغاء ترويج منشور | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 236 | حسم بلاغ | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 237 | قرار بلاغ | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 238 | عرض تفاصيل بلاغ | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 239 | طلب مراجعة رسائل مرفوض | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 240 | فتح مراجعة بلاغ رسالة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 241 | جلب سياق بلاغ رسالة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 242 | إغلاق مراجعة رسائل | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 243 | منح صلاحية مرفوض | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 244 | سحب صلاحية مرفوض | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 245 | منح صلاحية | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 246 | سحب صلاحية | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 247 | منح الأنيميشن | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 248 | سحب الأنيميشن | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 253 | غير محدد | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 261 | حساب | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 263 | ملف شخصي | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 265 | طعن | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 267 | تعطيل | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 269 | منشور | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 271 | رسالة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 273 | بلاغ منشور | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 275 | بلاغ قصة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 277 | بلاغ حساب | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 279 | غير محدد | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 289 | بدون اسم | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 295 | بدون اسم مستخدم | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 309 | بدون اسم | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 311 | حساب مسجّل بلا ملف شخصي | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 354 | الحسابات والمستخدمون | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 355 | عرض الحسابات وبياناتها المسموحة. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 360 | التعطيل والطعون | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 361 | تعطيل الحسابات وإعادة تفعيلها وحسم الطعون. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 366 | إدارة المحتوى | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 367 | إشراف المحتوى المخالف. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 372 | التوصية والترويج | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 373 | توصية المنشورات وترويجها بمدة محددة. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 378 | مراجعة البلاغات | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 379 | مراجعة البلاغات وحسمها. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 384 | بلاغات المشاكل | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 385 | الاطلاع على بلاغات المشاكل والأعطال التي يرسلها المستخدمون وصورها. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 390 | مراجعة الرسائل | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 391 | مراجعة بلاغات الرسائل: بلاغ حقيقي وسبب مسجّل وسياق 25 رسالة فقط. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 396 | سجلات التدقيق | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 397 | قراءة سجل التدقيق الإداري. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 402 | فحص النظام والإشعارات | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 403 | مراقبة الإشعارات وتشخيص النظام، وتشغيل الإعلانات العادية وحدود إدارتها. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 431 | إدارة الأدوار والصلاحيات | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 433 | منح الصلاحيات الفردية وسحبها على الحسابات المسجّلة؛ محصورة في الحساب الإداري المعتمد ولا تُمنح لغيره. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 439 | الخزينة والمالية | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 441 | صلاحيات مالية محصورة في الحساب المالي المعتمد؛ تُعرض كاملة في القائمة ولا تُمنح من اللوحة. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 453 | منح الهدايا | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 454 | السماح للحساب بإرسال الهدايا مجاناً دون خصم العملات أو مشاهدة الإعلانات. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 460 | زوار الملف | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 461 | إتاحة شاشة «زوار الملف» لصاحب الحساب ليرى من زار ملفه الشخصي. مستقلة ولا تمنح أي صلاحية إدارية أو وصولاً للوحة. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 475 | منح الأنيميشن | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/format.ts | 477 | تشغيل حركة الدخول السينمائية في الملف الشخصي لهذا الحساب أو سحبها منه. استحقاق مستقل لا يمنح أي صلاحية إدارية. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/menu.ts | 26 | تعطيل الحساب | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/menu.ts | 32 | توثيق الحساب | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/menu.ts | 38 | عرض بيانات المستخدم | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/menu.ts | 44 | حذف الحساب نهائياً | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/menu.ts | 61 | إلغاء التعطيل | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/menu.ts | 61 | تعطيل الحساب | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/menu.ts | 62 | إلغاء توثيق الحساب | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/menu.ts | 62 | توثيق الحساب | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/reportTarget.ts | 21 | العنصر المبلّغ عنه لم يعد متاحاً | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/reportTarget.ts | 43 | عرض المنشور | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/reportTarget.ts | 45 | عرض الريل | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/reportTarget.ts | 47 | عرض الستوري | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/reportTarget.ts | 49 | عرض الملف الشخصي | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/reportTarget.ts | 51 | عرض التعليق | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/reportTarget.ts | 53 | عرض العنصر | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/sections.ts | 38 | الحسابات والمستخدمون | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/sections.ts | 39 | الطعن | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/sections.ts | 40 | المحتوى والتوصية والترويج | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/sections.ts | 41 | البلاغات | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/sections.ts | 42 | مراجعة الرسائل | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/sections.ts | 43 | الأدوار والصلاحيات | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/sections.ts | 44 | سجلات التدقيق | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/sections.ts | 45 | فحص النظام والإشعارات | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/sections.ts | 46 | بلاغات المشاكل | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/sections.ts | 47 | إدارة الإعلانات | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/sections.ts | 48 | إرسال إشعار | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/sections.ts | 49 | مكتبة الأصوات | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/sections.ts | 50 | الرقم التأسيسي | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/console/sections.ts | 51 | اليوزرات | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/hooks/useMySuspension.ts | 69 | تعذّر التحقق من حالة التعطيل | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 71 | قراءة الأرصدة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 71 | الاطلاع على أرصدة المستخدمين والخزينة. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 72 | قراءة المدفوعات | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 72 | الاطلاع على المدفوعات وأعلى الحزم. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 73 | التحويلات المالية | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 73 | تنفيذ التحويلات المالية وعمليات الخزينة. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 74 | طلبات السحب | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 74 | مراجعة واعتماد طلبات السحب. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 75 | السجلات المالية | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 75 | الاطلاع على السجلات المالية والتدقيق المالي. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 77 | إدارة الحسابات والمستخدمين | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 77 | عرض وإدارة الحسابات والمستخدمين. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 78 | التعطيل والحذف والطعون | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 78 | تعطيل الحسابات مؤقتاً/ دائماً ومراجعة الطعون. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 79 | الحذف النهائي الآمن | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 79 | حذف الحسابات وفق سياسة احتفاظ آمنة. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 80 | إدارة المحتوى | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 80 | إدارة المنشورات والقصص والتعليقات وحذف المخالف. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 81 | توصية المنشورات وترويجها | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 81 | توصية المنشورات وترويجها وترتيب أولويتها. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 82 | البلاغات والمراجعة القانونية | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 82 | مراجعة البلاغات الرسمية وحلّها. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 83 | قراءة بلاغات المشاكل | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 83 | الاطلاع على بلاغات المشاكل والأعطال التي يرسلها المستخدمون وصورها. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 84 | مراجعة الرسائل المصرح بها | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 84 | الاطلاع على الرسائل فقط بمرجع قانوني/بلاغ موثّق. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 85 | إدارة الأدوار والصلاحيات | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 85 | منح/سحب صلاحيات مفوّضة مضبوطة. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 86 | أدوات فحص النظام والإشعارات | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 86 | مراقبة الإشعارات وتشخيص النظام. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 87 | إدارة الإعلانات | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 87 | تشغيل/إيقاف الإعلانات العادية وحدودها لكل موضع (لا علاقة لها بالمكافأة). | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 88 | سجلات التدقيق | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 88 | الاطلاع على سجل التدقيق الإداري. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 89 | منح الهدايا مجاناً | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 89 | إرسال الهدايا ونقاط الشعبية دون خصم العملات أو مشاهدة إعلانات المكافآت. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 91 | زوار الملف | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 91 | إتاحة شاشة «زوار الملف» لصاحب الحساب ليرى من زار ملفه الشخصي. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 179 | التفويض محصور في الحسابات الإدارية فقط. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 182 | هذه الصلاحية غير قابلة للتفويض (مالية أو إدارة أدوار). | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 187 | لا يمكن منح صلاحيات إدارية لغير الحسابات الإدارية. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/permissions/catalog.ts | 196 | المفوّض لا يملك هذه الصلاحية ليمنحها. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/appealAttachments.ts | 62 | الجلسة غير متاحة؛ لم يُرفع الملف. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/appealAttachments.ts | 68 | عميل التخزين غير متاح؛ لم يُرفع الملف. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/appealAttachments.ts | 75 | تعذّر رفع الملف. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/appealAttachments.ts | 78 | تعذّر رفع الملف. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/appealAttachments.ts | 87 | عميل التخزين غير متاح. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/appealAttachments.ts | 88 | لا يوجد مرفق لهذا الطعن. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/appealAttachments.ts | 94 | تعذّر إنشاء رابط العرض. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/appealAttachments.ts | 98 | تعذّر إنشاء رابط العرض. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/appealPolicy.ts | 52 | اكتب سبباً من ${…} أحرف على الأقل. | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/services/appealPolicy.ts | 52 | } أحرف على الأقل.` | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/appealPolicy.ts | 53 | أرفق صورة أو مستنداً داعماً لطلبك. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/appealPolicy.ts | 54 | الملفات المسموحة: PNG أو JPG أو WEBP أو PDF أو DOC أو DOCX فقط. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/appealPolicy.ts | 55 | حجم الملف يجب ألا يتجاوز 10 ميجابايت. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/appealPolicy.ts | 56 | الملف المختار فارغ؛ اختر ملفاً آخر. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/appealPolicy.ts | 57 | لديك طلب مفتوح قيد المراجعة؛ لا يمكن إرسال طلب جديد قبل حسمه. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/appealPolicy.ts | 58 | تعذّر إرسال الطلب. حاول مجدداً. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/appealPolicy.ts | 127 | جديد | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/appealPolicy.ts | 128 | قيد المراجعة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/appealPolicy.ts | 129 | مقبول | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/appealPolicy.ts | 130 | مرفوض | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/appealPolicy.ts | 149 | تم قبول طلب المراجعة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/appealPolicy.ts | 150 | أُلغي تعطيل حسابك، ويُفتح التطبيق تلقائياً خلال لحظات. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/appealPolicy.ts | 155 | تم رفض طلب المراجعة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/appealPolicy.ts | 158 | بقي التعطيل فعّالاً بعد مراجعة طلبك. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/appealPolicy.ts | 163 | طلبك قيد المراجعة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/appealPolicy.ts | 164 | استُلم طلبك ويُراجعه فريق الإدارة. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/appealPolicy.ts | 169 | طلبك قيد المراجعة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/appealPolicy.ts | 170 | استُلم طلبك ويُراجعه فريق الإدارة. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 82 | عميل Supabase غير متاح؛ العملية لم تُنفّذ. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 85 | فشل استدعاء الخادم. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 87 | نتيجة خادم غير صالحة؛ رُفضت العملية. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 90 | استثناء غير متوقع. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 202 | عميل Supabase غير متاح؛ العملية لم تُنفّذ. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 211 | فشل استدعاء الخادم. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 212 | نتيجة خادم غير صالحة؛ رُفضت العملية. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 216 | رُفض القرار على الخادم. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 230 | استثناء غير متوقع. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 259 | رُفض فتح مراجعة الرسائل. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 275 | عميل Supabase غير متاح؛ العملية لم تُنفّذ. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 282 | فشل استدعاء الخادم. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 285 | نتيجة خادم غير صالحة؛ رُفض الفتح. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 287 | استثناء غير متوقع. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 296 | عميل Supabase غير متاح؛ العملية لم تُنفّذ. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 301 | فشل استدعاء الخادم. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 304 | نتيجة خادم غير صالحة؛ رُفض الجلب. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 306 | استثناء غير متوقع. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 315 | عميل Supabase غير متاح؛ العملية لم تُنفّذ. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 320 | فشل استدعاء الخادم. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 324 | رُفض إغلاق المراجعة. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 329 | استثناء غير متوقع. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 392 | عميل Supabase غير متاح؛ العملية لم تُنفّذ. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 397 | فشل استدعاء الخادم. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 400 | رفض الخادم عرض سجل الرسائل. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 402 | استثناء غير متوقع. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 441 | عميل Supabase غير متاح؛ لم تُقرأ الصورة. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 447 | تعذّر تجهيز رابط موقّع للصورة. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 451 | استثناء غير متوقع أثناء قراءة الصورة. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 478 | عميل Supabase غير متاح؛ العملية لم تُنفّذ. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 481 | فشل استدعاء الخادم. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 485 | نتيجة خادم غير صالحة؛ لم يُحذف الصوت. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 499 | استثناء غير متوقع. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 508 | أدخل اسماً للصوت. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 510 | الاسم طويل جداً؛ الحد الأقصى ${…} حرفاً. | admin | ديناميكي (template) | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 510 | } حرفاً.` | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 513 | عميل Supabase غير متاح؛ العملية لم تُنفّذ. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 519 | فشل استدعاء الخادم. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 523 | نتيجة خادم غير صالحة؛ لم يُغيّر الاسم. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/console.ts | 536 | استثناء غير متوقع. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/rpc.ts | 78 | عميل Supabase غير متاح؛ العملية لم تُنفّذ. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/rpc.ts | 83 | فشل استدعاء الخادم. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/rpc.ts | 88 | نتيجة خادم غير صالحة؛ رُفضت العملية. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/rpc.ts | 92 | استثناء غير متوقع. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/rpc.ts | 259 | قرار إداري | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/rpc.ts | 420 | عميل Supabase غير متاح؛ العملية لم تُنفّذ. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/rpc.ts | 426 | تعذّر تنفيذ طلب الحذف. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/rpc.ts | 430 | لم يؤكد الخادم حذف المستخدم. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/rpc.ts | 434 | فشل طلب الحذف. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/rpc.ts | 597 | رفض الخادم العملية دون بيان السبب. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/rpc.ts | 610 | عميل Supabase غير متاح؛ العملية لم تُنفّذ. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/rpc.ts | 615 | فشل استدعاء الخادم. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/rpc.ts | 619 | نتيجة خادم غير صالحة؛ رُفضت العملية. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/rpc.ts | 623 | استثناء غير متوقع. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/rpc.ts | 701 | عميل Supabase غير متاح لهذه الجلسة | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/rpc.ts | 706 | تعذّر التحقق من حالة التعطيل | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/rpc.ts | 707 | استجابة غير صالحة من الخادم | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/rpc.ts | 718 | خطأ غير متوقع | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/rpc.ts | 939 | رفض الخادم العملية دون بيان السبب. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/rpc.ts | 952 | عميل Supabase غير متاح؛ العملية لم تُنفّذ. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/rpc.ts | 957 | فشل استدعاء الخادم. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/rpc.ts | 961 | نتيجة خادم غير صالحة؛ رُفضت العملية. | admin | literal عربي | الملف غير محوَّل |
| features/admin-panel/services/rpc.ts | 965 | استثناء غير متوقع. | admin | literal عربي | الملف غير محوَّل |
| features/core-accounts/admin/guard.ts | 28 | الجلسة غير محسومة أو غير مصادقة | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/admin/guard.ts | 32 | دخول لوحة الإدارة محصور في الحسابات الإدارية فقط؛ دورك الحالي: | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/admin/service.ts | 50 | فشل جلب الدور من الخادم؛ الجلسة غير محسومة. | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/admin/service.ts | 59 | لم يؤكد الخادم صلاحية المسؤول لهذه الجلسة. | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/admin/service.ts | 63 | الحساب المالي لا يدخل لوحة الإدارة المجتمعية. | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/admin/service.ts | 69 | دخول لوحة الإدارة محصور في الحسابات الإدارية فقط؛ دورك الحالي: | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/admin/service.ts | 78 | غير مصرح | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/admin/service.ts | 82 | صلاحية محصورة في المؤسس | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/admin/service.ts | 101 | غير مصرح | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/admin/service.ts | 105 | صلاحية محصورة في المؤسس | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/admin/service.ts | 117 | غير مصرح | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/components/AdminDashboard.tsx | 33 | جاري التحقق من صلاحية الإدارة... | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/AdminDashboard.tsx | 44 | لوحة الإدارة اليومية | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/AdminDashboard.tsx | 47 | غير مصرح بالدخول | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/AdminDashboard.tsx | 48 | هذه اللوحة محصورة في المؤسس والمسؤول فقط. دورك الحالي: | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/AdminDashboard.tsx | 48 | غير محدد | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/components/AdminDashboard.tsx | 59 | لوحة الإدارة اليومية | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/AdminDashboard.tsx | 61 | للمؤسس والمسؤول ( | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/AdminDashboard.tsx | 61 | ). ممنوع من صلاحيات المؤسس المالية. | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/AdminDashboard.tsx | 67 | الدور | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/AdminDashboard.tsx | 72 | تحديث الحالة | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/AdminDashboard.tsx | 78 | إدارة المستخدمين | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/AdminDashboard.tsx | 80 | إدارة المستخدمين | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/components/AdminDashboard.tsx | 81 | اختبار من لوحة الإدارة | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/components/AdminDashboard.tsx | 82 | تنفيذ إجراء تجريبي (معلق الربط) | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/AdminDashboard.tsx | 87 | البلاغات والإشراف | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/AdminDashboard.tsx | 89 | الإشراف على المحتوى | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/components/AdminDashboard.tsx | 90 | اختبار الإشراف | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/components/AdminDashboard.tsx | 91 | إشراف تجريبي (معلق الربط) | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/AdminDashboard.tsx | 98 | سجل التدقيق الإداري | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/AdminDashboard.tsx | 100 | قراءة التدقيق | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/components/AdminDashboard.tsx | 102 | جلب السجل (معلق الربط) | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/AdminDashboard.tsx | 108 | حدود الصلاحية | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/AdminDashboard.tsx | 110 | لا يمكن لهذا الحساب الوصول إلى العمليات المالية للمؤسس، ولا تعديل جدول المؤسسين (sandbox.founders)، ولا تغيير دور أي مؤسس. أي محاولة تُسجل وتُرفض من الخادم. | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/AdminDashboard.tsx | 115 | خطأ | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/AdminDashboard.tsx | 123 | مسموح | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/components/AdminDashboard.tsx | 123 | ممنوع | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/components/CoreAccountNav.tsx | 20 | لوحة المؤسس | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/components/CoreAccountNav.tsx | 21 | لوحة الإدارة | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/components/CoreAccountNav.tsx | 22 | الحساب الرسمي | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/components/FounderPanel.tsx | 42 | جاري التحقق من صلاحية المؤسس... | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/FounderPanel.tsx | 54 | لوحة المؤسس السرية | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/FounderPanel.tsx | 57 | غير مصرح بالدخول | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/FounderPanel.tsx | 58 | هذه اللوحة محصورة في حساب المؤسس فقط. دورك الحالي: | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/FounderPanel.tsx | 58 | غير محدد | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/components/FounderPanel.tsx | 69 | لوحة المؤسس السرية | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/FounderPanel.tsx | 71 | متاحة فقط لحساب المؤسس ( | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/FounderPanel.tsx | 71 | ). التحقق المالي من sandbox.founders. | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/FounderPanel.tsx | 77 | حالة المؤسس المالي (sandbox.founders) | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/FounderPanel.tsx | 79 | مؤسس معتمد من الخادم | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/components/FounderPanel.tsx | 79 | غير معتمد كمؤسس في السandbox | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/components/FounderPanel.tsx | 79 | غير محسوم | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/components/FounderPanel.tsx | 83 | مؤسس | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/components/FounderPanel.tsx | 83 | غير مؤسس | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/components/FounderPanel.tsx | 88 | تعذر التحقق من المؤسس المالي | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/FounderPanel.tsx | 92 | إعادة التحقق | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/FounderPanel.tsx | 98 | العمليات المالية (المؤسس فقط) | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/FounderPanel.tsx | 101 | هذه العمليات تُنفّذ عبر دوال RPC مؤمنة في الخادم، وتُسجل في سجل التدقيق. responsible عن التحقق النهائي هو sandbox.founders. | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/FounderPanel.tsx | 105 | تُفتح نموذج منح العملات بعد ربط النموذج بالخادم | common | toast/alert | الملف غير محوَّل |
| features/core-accounts/components/FounderPanel.tsx | 106 | منح عملات تجريبية | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/FounderPanel.tsx | 108 | تُفتح نموذج الاسترداد بعد ربط النموذج بالخادم | common | toast/alert | الملف غير محوَّل |
| features/core-accounts/components/FounderPanel.tsx | 109 | استرداد شحن | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/FounderPanel.tsx | 118 | تقرير الجرد المالي (مرجع) | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/FounderPanel.tsx | 121 | عرض مرجعي للجرد المالي، للقراءة فقط: لا يُنفّذ عملية مالية، ولا يغيّر أي رصيد، ولا يعني أن الخزينة مكتملة. المحتوى يأتي من مصدر خاص بعد التحقق الخادمي. | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/FounderPanel.tsx | 128 | فتح شاشة الجرد المالي | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/FounderPanel.tsx | 136 | إدارة الأدوار (المؤسس فقط) | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/FounderPanel.tsx | 139 | إدارة المؤسسين | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/FounderPanel.tsx | 141 | إضافة/إزالة المؤسسين تُنفّذ عبر SQL خادمي فقط؛ لا تُرسل أي ادعاء بمنصب المؤسس من المتصفح. | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/FounderPanel.tsx | 144 | ربط إدارة المؤسسين (قيد الانتظار) | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/FounderPanel.tsx | 151 | لا توجد إجراءات مؤسسية متاحة لدورك الحالي | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/FounderPanel.tsx | 152 | الدور: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| features/core-accounts/components/FounderPanel.tsx | 152 | الدور غير محسوم | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/components/FounderPanel.tsx | 158 | خطأ في تحميل بيانات المؤسس | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/OfficialComposer.tsx | 35 | جاري التحقق من صلاحية الحساب الرسمي... | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/OfficialComposer.tsx | 46 | واجهة الحساب الرسمي | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/OfficialComposer.tsx | 49 | غير مصرح بالدخول | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/OfficialComposer.tsx | 50 | هذه الواجهة محصورة في الحساب الرسمي والمسؤول والمؤسس فقط. دورك الحالي: | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/OfficialComposer.tsx | 50 | غير محدد | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/components/OfficialComposer.tsx | 62 | منشور رسمي من واجهة الحساب الرسمي | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/components/OfficialComposer.tsx | 66 | تم إنشاء المنشور الرسمي (تجريبي) | common | toast/alert | الملف غير محوَّل |
| features/core-accounts/components/OfficialComposer.tsx | 68 | فشل إنشاء المنشور | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/components/OfficialComposer.tsx | 77 | إعلان رسمي من واجهة الحساب الرسمي | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/components/OfficialComposer.tsx | 81 | تم إرسال الإعلان (تجريبي) | common | toast/alert | الملف غير محوَّل |
| features/core-accounts/components/OfficialComposer.tsx | 83 | فشل إرسال الإعلان | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/components/OfficialComposer.tsx | 91 | واجهة الحساب الرسمي | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/OfficialComposer.tsx | 93 | للنشر والإعلانات والتنبيهات الرسمية ( | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/OfficialComposer.tsx | 93 | ). لا صلاحيات مؤسس أو إدارة عليا. | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/OfficialComposer.tsx | 100 | الدور | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/OfficialComposer.tsx | 105 | تحديث الحالة | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/OfficialComposer.tsx | 111 | إنشاء منشور رسمي | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/OfficialComposer.tsx | 113 | نص المنشور | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/OfficialComposer.tsx | 114 | اكتب المنشور الرسمي... | common | سمة JSX | الملف غير محوَّل |
| features/core-accounts/components/OfficialComposer.tsx | 116 | نشر منشور رسمي | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/OfficialComposer.tsx | 121 | إعلان رسمي | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/OfficialComposer.tsx | 123 | محتوى الإعلان | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/OfficialComposer.tsx | 124 | محتوى الإعلان... | common | سمة JSX | الملف غير محوَّل |
| features/core-accounts/components/OfficialComposer.tsx | 126 | إرسال إعلان | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/OfficialComposer.tsx | 133 | حدود الصلاحية | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/OfficialComposer.tsx | 135 | هذا الحساب لا يصل إلى لوحة المؤسس ولا لوحة الإدارة، ولا يمكنه تغيير أي دور أو الوصول إلى العمليات المالية. جميع العمليات تُسجل في سجل التدقيق. | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/OfficialComposer.tsx | 140 | خطأ | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/RoleGate.tsx | 24 | غير مصرح لك بهذه العملية | common | JSX | الملف غير محوَّل |
| features/core-accounts/components/RoleGate.tsx | 25 | الدور الحالي لا يحمل هذه الصلاحية. | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/founder/guard.ts | 30 | الجلسة غير محسومة أو غير مصادقة | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/founder/guard.ts | 34 | هذه العملية محصورة في المؤسس فقط؛ دورك الحالي: | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/founder/service.ts | 72 | محاولة منح غير مصرح بها: | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/founder/service.ts | 75 | غير مصرح | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/founder/service.ts | 110 | محاولة استرداد غير مصرح بها: | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/founder/service.ts | 113 | غير مصرح | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/official/guard.ts | 17 | الجلسة غير محسومة أو غير مصادقة | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/official/guard.ts | 21 | واجهة الحساب الرسمي محصورة في الحساب الرسمي والمسؤول والمؤسس فقط؛ دورك الحالي: | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/official/service.ts | 30 | دخول واجهة الحساب الرسمي محصور في الحساب الرسمي (والمؤسس/المسؤول)؛ دورك الحالي: | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/official/service.ts | 30 | غير محدد | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/official/service.ts | 34 | لم يُؤكد الخادم صلاحية الحساب الرسمي لهذه الجلسة. | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/official/service.ts | 43 | غير مصرح | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/official/service.ts | 47 | منشور رسمي | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/official/service.ts | 59 | غير مصرح | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/official/service.ts | 63 | إعلان رسمي | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/roles/definitions.ts | 50 | عرض الحسابات الأساسية | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/roles/definitions.ts | 51 | الاطلاع على قائمة الحسابات الأساسية وأدوارها. | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/roles/definitions.ts | 56 | تعديل الحسابات الأساسية | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/roles/definitions.ts | 57 | تعديل بيانات الحسابات الأساسية (معطّل — لا دور مسموح). | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/roles/definitions.ts | 62 | قراءة البيانات المالية للمؤسس | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/roles/definitions.ts | 63 | الاطلاع على السجل المالي والإجماليات عبر sandbox.founders. | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/roles/definitions.ts | 68 | كتابة العمليات المالية للمؤسس | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/roles/definitions.ts | 69 | منح عملات، استرداد، تفعيل اشتراكات، إلخ (مؤسس فقط). | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/roles/definitions.ts | 74 | إدارة أدوار المؤسسين | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/roles/definitions.ts | 75 | إضافة/إزالة المؤسسين من sandbox.founders (معطّل — لا دور مسموح). | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/roles/definitions.ts | 80 | إدارة المستخدمين | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/roles/definitions.ts | 81 | عرض وتعديل وحظر المستخدمين العاديين. | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/roles/definitions.ts | 86 | إدارة البلاغات | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/roles/definitions.ts | 87 | مراجعة البلاغات وحلها وحذف المحتوى المخالف. | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/roles/definitions.ts | 92 | الإشراف على المحتوى | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/roles/definitions.ts | 93 | إخفاء/حذف المنشورات والتعليقات والإبلاغات. | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/roles/definitions.ts | 98 | قراءة سجل التدقيق الإداري | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/roles/definitions.ts | 99 | الاطلاع على إجراءات المسؤولين المسجلة. | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/roles/definitions.ts | 104 | إنشاء منشورات رسمية | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/roles/definitions.ts | 105 | نشر منشورات باسم الحساب الرسمي. | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/roles/definitions.ts | 110 | إنشاء إعلانات رسمية | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/roles/definitions.ts | 111 | نشر إعلانات وتنبيهات رسمية تصل للمستخدمين. | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/roles/definitions.ts | 116 | إرسال تنبيهات رسمية | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/roles/definitions.ts | 117 | إرسال إشعارات نظامية للمستخدمين. | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/services/rbac.ts | 143 | [core-accounts] فشل التحقق من ${…} من الخادم: | common | ديناميكي (template) | الملف غير محوَّل |
| features/core-accounts/services/rbac.ts | 143 | } من الخادم:` | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/services/rbac.ts | 148 | [core-accounts] استثناء أثناء التحقق من ${…}: | common | ديناميكي (template) | الملف غير محوَّل |
| features/core-accounts/treasury-inventory/access.ts | 36 | المؤسس المالي | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/treasury-inventory/access.ts | 38 | الحساب الإداري | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/treasury-inventory/access.ts | 40 | الحساب الرسمي | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/treasury-inventory/access.ts | 42 | حساب عادي | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/treasury-inventory/access.ts | 44 | غير محسوم | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/treasury-inventory/access.ts | 59 | تعذّر التحقق خادمياً من هوية الحساب أو صلاحيته: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| features/core-accounts/treasury-inventory/access.ts | 69 | الجلسة غير محسومة أو غير مصادقة: الدور يُقرأ من الخادم وحده (aani_current_account_role)، ولا يُشتق في الواجهة. | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/treasury-inventory/access.ts | 75 | هذه الشاشة محصورة في المؤسس المالي وحده. دورك الحالي: ${…}. | common | ديناميكي (template) | الملف غير محوَّل |
| features/core-accounts/treasury-inventory/access.ts | 82 | صلاحية المؤسس المالي غير مؤكدة خادمياً (aani_has_permission: core.founder.financial.read)؛ لا يُعرض التقرير بلا تحقق خادمي. | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/treasury-inventory/components/FinancialInventoryPage.tsx | 107 | الجرد المالي | common | JSX | الملف غير محوَّل |
| features/core-accounts/treasury-inventory/components/FinancialInventoryPage.tsx | 110 | جارٍ التحقق خادمياً من هوية الحساب وصلاحيته… | common | JSX | الملف غير محوَّل |
| features/core-accounts/treasury-inventory/components/FinancialInventoryPage.tsx | 125 | الجرد المالي | common | JSX | الملف غير محوَّل |
| features/core-accounts/treasury-inventory/components/FinancialInventoryPage.tsx | 127 | غير مصرّح بالدخول. | common | JSX | الملف غير محوَّل |
| features/core-accounts/treasury-inventory/components/FinancialInventoryPage.tsx | 130 | دورك الحالي: | common | JSX | الملف غير محوَّل |
| features/core-accounts/treasury-inventory/components/FinancialInventoryPage.tsx | 130 | . الشاشة مرجعية للجرد المالي وحده، ولا تُنفّذ أي عملية مالية. | common | JSX | الملف غير محوَّل |
| features/core-accounts/treasury-inventory/components/FinancialInventoryPage.tsx | 139 | إعادة التحقق | common | JSX | الملف غير محوَّل |
| features/core-accounts/treasury-inventory/components/FinancialInventoryPage.tsx | 146 | رجوع إلى واجهة المؤسس | common | JSX | الملف غير محوَّل |
| features/core-accounts/treasury-inventory/components/FinancialInventoryPage.tsx | 163 | رجوع | common | JSX | الملف غير محوَّل |
| features/core-accounts/treasury-inventory/components/FinancialInventoryPage.tsx | 165 | الجرد المالي — مرجع للقراءة فقط | common | JSX | الملف غير محوَّل |
| features/core-accounts/treasury-inventory/components/FinancialInventoryPage.tsx | 174 | هذه الشاشة مرجع للجرد فقط، ولا تعني اكتمال الخزينة أو جاهزية العمليات المالية الحقيقية. لا تُنفّذ أي عملية مالية، ولا تعرض أرقاماً غير قادمة من مصدر الجرد الخاص | common | JSX | الملف غير محوَّل |
| features/core-accounts/treasury-inventory/components/FinancialInventoryPage.tsx | 184 | جارٍ جلب محتوى الجرد من المصدر الخاص بعد التحقق الخادمي… | common | JSX | الملف غير محوَّل |
| features/core-accounts/treasury-inventory/components/FinancialInventoryPage.tsx | 195 | لا يُعرض أي محتوى بديل ولا نصّ مخترع: المحتوى في مصدر خاص وحده، والدخول إليه يحتاج جلسة المؤسس المالي وصلاحيته ونشر المصدر. | common | JSX | الملف غير محوَّل |
| features/core-accounts/treasury-inventory/components/FinancialInventoryPage.tsx | 203 | إعادة المحاولة | common | JSX | الملف غير محوَّل |
| features/core-accounts/treasury-inventory/services/privateReport.ts | 17 | محتوى الجرد محفوظ في مصدر خاص، ولم يُرفع إليه بعد أو أن دالة المصدر غير منشورة. لا يُعرض أي محتوى بديل. | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/treasury-inventory/services/privateReport.ts | 18 | رفض الخادم: هذا المحتوى للمؤسس المالي وحده. | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/treasury-inventory/services/privateReport.ts | 19 | يجب تسجيل الدخول بحساب المؤسس المالي. | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/treasury-inventory/services/privateReport.ts | 20 | المصدر الخاص غير مهيّأ على الخادم بعد. | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/treasury-inventory/services/privateReport.ts | 21 | تعذّر جلب محتوى الجرد من المصدر الخاص. | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/treasury-inventory/services/privateReport.ts | 59 | نتيجة المصدر الخاص غير صالحة؛ لا يُعرض محتوى غير متحقق. | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/types/account.ts | 59 | المؤسس / المشرف الفائق — الصلاحية المالية العليا والتحكم الكامل. | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/types/account.ts | 61 | لا يُشارك صلاحياته المالية مع أي دور آخر. | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/types/account.ts | 62 | مصدر الحقيقة لصلاحياته المالية هو جدول sandbox.founders فقط. | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/types/account.ts | 68 | حساب الإدارة اليومية — المستخدمين، البلاغات، المحتوى، الإشراف. | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/types/account.ts | 70 | ممنوع من الوصول إلى صلاحيات المؤسس المالية. | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/types/account.ts | 71 | ممنوع من تغيير صلاحيات المؤسس أو جدولة المؤسسين. | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/types/account.ts | 77 | حساب آني الرسمي — النشر، الإعلانات، التنبيهات، التواصل الرسمي. | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/types/account.ts | 79 | لا يمتلك صلاحيات المؤسس أو الإدارة العليا. | common | literal عربي | الملف غير محوَّل |
| features/core-accounts/types/account.ts | 80 | ممنوع من دخول لوحة المؤسس أو لوحة الإدارة. | common | literal عربي | الملف غير محوَّل |
| features/profile-cinematic-entry/service.ts | 140 | تعذّر تنفيذ العملية. | profile | literal عربي | الملف غير محوَّل |
| features/profile-cinematic-entry/service.ts | 144 | استجابة غير متوقعة من الخادم. | profile | literal عربي | الملف غير محوَّل |
| features/profile-cinematic-entry/service.ts | 150 | رفض الخادم العملية. | profile | literal عربي | الملف غير محوَّل |
| features/profile-cinematic-entry/service.ts | 160 | لا حساب محدد. | profile | literal عربي | الملف غير محوَّل |
| features/profile-cinematic-entry/service.ts | 178 | لا حساب محدد. | profile | literal عربي | الملف غير محوَّل |
| features/profile-visitors/ProfileVisitorsScreen.tsx | 44 | تعذر تحديد الحساب الحالي. | profile | literal عربي | الملف غير محوَّل |
| features/profile-visitors/ProfileVisitorsScreen.tsx | 106 | زوار الملف | profile | سمة JSX | الملف غير محوَّل |
| features/profile-visitors/ProfileVisitorsScreen.tsx | 114 | العودة | profile | سمة JSX | الملف غير محوَّل |
| features/profile-visitors/ProfileVisitorsScreen.tsx | 123 | زوار الملف | profile | JSX | الملف غير محوَّل |
| features/profile-visitors/ProfileVisitorsScreen.tsx | 126 | زائر | profile | JSX | الملف غير محوَّل |
| features/profile-visitors/ProfileVisitorsScreen.tsx | 147 | إعادة المحاولة | profile | JSX | الملف غير محوَّل |
| features/profile-visitors/ProfileVisitorsScreen.tsx | 153 | لا يوجد زوار للملف بعد. | profile | JSX | الملف غير محوَّل |
| features/profile-visitors/ProfileVisitorsScreen.tsx | 154 | سيظهر هنا من يفتح ملفك الشخصي. | profile | JSX | الملف غير محوَّل |
| features/profile-visitors/ProfileVisitorsScreen.tsx | 164 | مستخدم | profile | literal عربي | الملف غير محوَّل |
| features/profile-visitors/ProfileVisitorsScreen.tsx | 176 | الملف الشخصي لـ ${…} | profile | سمة JSX (ديناميكي) | الملف غير محوَّل |
| features/profile-visitors/ProfileVisitorsScreen.tsx | 208 | اسم المستخدم غير متاح | profile | literal عربي | الملف غير محوَّل |
| features/profile-visitors/ProfileVisitorsScreen.tsx | 213 | اسم المستخدم غير متاح | profile | literal عربي | الملف غير محوَّل |
| features/profile-visitors/ProfileVisitorsScreen.tsx | 221 | آخر زيارة: | profile | JSX | الملف غير محوَّل |
| features/profile-visitors/ProfileVisitorsScreen.tsx | 252 | جارٍ التحميل… | profile | literal عربي | الملف غير محوَّل |
| features/profile-visitors/ProfileVisitorsScreen.tsx | 252 | تحميل المزيد | profile | literal عربي | الملف غير محوَّل |
| features/profile-visitors/service.ts | 95 | الاتصال بقاعدة البيانات غير متاح. | profile | literal عربي | الملف غير محوَّل |
| features/profile-visitors/service.ts | 101 | تعذر تحميل زوار الملف. | profile | literal عربي | الملف غير محوَّل |
| features/profile-visitors/service.ts | 103 | تعذر تحميل زوار الملف. | profile | literal عربي | الملف غير محوَّل |
| features/profile-visitors/service.ts | 106 | تعذر تحميل زوار الملف. | profile | literal عربي | الملف غير محوَّل |
| features/profile-visitors/service.ts | 159 | غير متاح | profile | literal عربي | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 164 | تعذّر تجهيز مفتاح العملية على هذا الجهاز. | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 211 | جارٍ تحميل مشتريات Qi... | payments | JSX | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 220 | شراء العملات والإضافات | payments | JSX | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 224 | وسيلة الدفع الوحيدة: | payments | JSX | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 240 | شراء العملات | payments | JSX | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 243 | الإضافات والتوثيق | payments | JSX | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 246 | السجل والفواتير | payments | JSX | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 253 | تأكيد الطلب | payments | JSX | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 259 | ما يُضاف | payments | JSX | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 262 | } عملة` | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 263 | استحقاق خدمة واحد | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 270 | وسيلة الدفع | payments | JSX | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 272 | لا وسيلة أخرى معتمدة. | payments | JSX | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 277 | رجوع | payments | JSX | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 280 | جارٍ إنشاء الطلب... | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 280 | متابعة الدفع | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 286 | حالة عملية الشراء | payments | JSX | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 293 | إعادة المحاولة تستخدم الطلب نفسه ومفتاح العملية ذاته، فلا يُنشأ طلب ثانٍ. | payments | JSX | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 304 | جارٍ إعادة المحاولة... | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 304 | إعادة محاولة الدفع | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 314 | جارٍ الإلغاء... | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 314 | إلغاء الطلب | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 318 | عرض السجل | payments | JSX | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 324 | سجل المشتريات والفواتير | payments | JSX | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 326 | وسيلة الدفع | payments | JSX | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 329 | تعذّر تحميل السجل الآن. | payments | JSX | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 344 | الإضافات والتوثيق بالدفع المباشر | payments | JSX | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 347 | حالة طلب التوثيق | payments | JSX | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 351 | تعذّر تحميل كتالوج الإضافات الآن. | payments | JSX | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 364 | شراء بالدفع المباشر | payments | JSX | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 373 | باقات العملات | payments | JSX | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 374 | تعذّر تحميل الكتالوج الآن. | payments | JSX | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 386 | عدد العملات | payments | JSX | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 387 | عملة | payments | JSX | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 391 | اختيار هذه الباقة | payments | JSX | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 398 | لا تُضاف العملات إلا بعد تأكيد الدفع من الخادم، ولا يحدد التطبيق عددها. | payments | JSX | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 411 | باقة عملات | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 411 | خدمة رقمية | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 415 | الفاتورة | payments | JSX | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 421 | } عملة` | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/components/QiPurchasesScreen.tsx | 422 | استحقاق خدمة | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/model.ts | 14 | بطاقة Qi Mastercard — مصرف الرافدين | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/model.ts | 48 | بانتظار تأكيد الدفع | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/model.ts | 49 | مدفوع ومؤكّد خادمياً | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/model.ts | 50 | فشل الدفع | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/model.ts | 51 | ملغى | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/model.ts | 52 | مسترد | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/model.ts | 56 | لم يكتمل الدفع بعد، ولم تُضف أي عملات. | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/model.ts | 57 | أكّد الخادم الدفع؛ العملات أو الاستحقاق مسجّلة على الخادم. | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/model.ts | 58 | لم ينجح الدفع؛ لم تُضف أي عملات. | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/model.ts | 59 | أُلغي الطلب قبل الدفع؛ لم تُضف أي عملات. | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/model.ts | 60 | سُجّل الاسترداد؛ عُكس ما أمكن من العملات أو أُلغي الاستحقاق. | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/model.ts | 64 | الكتالوج غير مهيّأ بعد. لا تُعرض أسعار أو باقات غير معتمدة من المشغّل. | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/model.ts | 67 | لا مشتريات بعد. تظهر هنا الفواتير وحالة كل عملية. | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/model.ts | 70 | الدفع عبر Qi غير مفعّل بعد: يُنشأ الطلب ويبقى بانتظار الدفع حتى تصل وثائق Qi وحساب التاجر. | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/model.ts | 73 | العودة من صفحة الدفع ليست دليلاً على نجاح العملية: الحالة تُقرأ من الخادم وحده. | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/model.ts | 76 | دفع طلب التوثيق لا يمنح شارة التوثيق. تبقى الموافقة على الشارة في آلية التوثيق الإدارية القائمة، ولا تُكتب من هنا. | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/model.ts | 79 | شراء الإضافات والتوثيق يتم بالدفع المباشر: لا تُخصم أي عملات من المحفظة. | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/model.ts | 90 | } د.ع` | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/model.ts | 178 | باقة عملات | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/model.ts | 179 | خدمة رقمية | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/model.ts | 230 | لا طلب توثيق مدفوع بعد. | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/model.ts | 231 | دُفع طلب التوثيق — بانتظار المراجعة الإدارية. | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/model.ts | 232 | استُرد طلب التوثيق؛ لا توثيق مقابل الدفع. | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/model.ts | 236 | طلب التوثيق | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/model.ts | 241 | خدمة رقمية | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/service.ts | 23 | تعذّر تحميل الكتالوج الآن. | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/service.ts | 24 | تعذّر تحميل سجل المشتريات الآن. | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/service.ts | 25 | تعذّر إنشاء طلب الشراء الآن. | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/service.ts | 26 | ردّ الخادم على طلب الشراء غير صالح. | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/service.ts | 100 | تعذّر إلغاء الطلب؛ لم يتغيّر شيء وأعد المحاولة. | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/service.ts | 104 | لم يُلغَ الطلب؛ أعد المحاولة. | payments | literal عربي | الملف غير محوَّل |
| features/qi-payments/service.ts | 106 | أُلغي الطلب قبل الدفع؛ لم تُضف أي عملات. | payments | literal عربي | الملف غير محوَّل |
| hooks/useAppSession.ts | 121 | تعذر استعادة الجلسة | common | literal عربي | الملف غير محوَّل |
| hooks/usePosts.ts | 1014 | تعذر الاتصال بقاعدة البيانات. تحقق من إعدادات Supabase. | common | literal عربي | الملف غير محوَّل |
| hooks/usePosts.ts | 1168 | تعذر تحميل إعادات النشر: صلاحيات القراءة (RLS) تمنع قراءة سجلات reposts لهذا الحساب. | common | literal عربي | الملف غير محوَّل |
| hooks/usePosts.ts | 1169 | تعذر تحميل إعادات النشر من قاعدة البيانات. حاول التحديث، وإن استمر الخطأ راجع سجلات التشخيص. | common | literal عربي | الملف غير محوَّل |
| hooks/usePosts.ts | 1225 | مستخدم | common | literal عربي | الملف غير محوَّل |
| hooks/usePosts.ts | 1230 | مستخدم | common | literal عربي | الملف غير محوَّل |
| hooks/usePosts.ts | 1332 | تعذر قراءة المنشورات بسبب صلاحيات جدول posts. راجع GRANT وسياسات RLS في Supabase لدور authenticated. | common | literal عربي | الملف غير محوَّل |
| hooks/usePosts.ts | 1333 | تعذر تحميل ${…}. أعد المحاولة بعد لحظات.${…} | common | ديناميكي (template) | الملف غير محوَّل |
| hooks/usePosts.ts | 1333 | الريلز | common | literal عربي | الملف غير محوَّل |
| hooks/usePosts.ts | 1333 | المنشورات | common | literal عربي | الملف غير محوَّل |
| hooks/usePosts.ts | 1333 | }. أعد المحاولة بعد لحظات.${ | common | literal عربي | الملف غير محوَّل |
| hooks/usePosts.ts | 1337 | فشل تحميل المنشورات | common | literal عربي | الملف غير محوَّل |
| hooks/usePosts.ts | 1339 | تعذر تحميل المنشورات. راجع التفاصيل التشخيصية ثم أعد المحاولة. | common | literal عربي | الملف غير محوَّل |
| i18n/config.ts | 14 | العربية | common | literal عربي | الملف غير محوَّل |
| i18n/config.ts | 15 | کوردی | common | literal عربي | الملف غير محوَّل |
| lib/accountAuth.ts | 72 | أدخل بريدًا إلكترونيًا أو اسم مستخدم صالحًا أو رقم هاتف (07XX XXX XXXX أو +964…). | common | literal عربي | الملف غير محوَّل |
| lib/accountAuth.ts | 182 | الهاتف | common | literal عربي | الملف غير محوَّل |
| lib/accountAuth.ts | 195 | انتهت صلاحية الرمز أو أنه غير صحيح. أعد إرسال رمز جديد ثم أدخله. | common | literal عربي | الملف غير محوَّل |
| lib/accountAuth.ts | 198 | تجاوزت عدد المحاولات المسموح. انتظر قليلاً ثم أعد المحاولة. | common | literal عربي | الملف غير محوَّل |
| lib/accountAuth.ts | 201 | هذا الرقم مرتبط بحساب آخر. استخدم رقماً مختلفاً. | common | literal عربي | الملف غير محوَّل |
| lib/accountAuth.ts | 204 | كلمة المرور الحالية غير صحيحة. | common | literal عربي | الملف غير محوَّل |
| lib/accountAuth.ts | 207 | اختر كلمة مرور مختلفة عن كلمة المرور السابقة. | common | literal عربي | الملف غير محوَّل |
| lib/accountAuth.ts | 210 | كلمة المرور ضعيفة. استخدم ${…} أحرف على الأقل. | common | ديناميكي (template) | الملف غير محوَّل |
| lib/accountAuth.ts | 210 | } أحرف على الأقل.` | common | literal عربي | الملف غير محوَّل |
| lib/accountAuth.ts | 213 | إرسال رمز SMS غير متمكّن في مشروع Supabase. فعّل مزوّد الرسائل في لوحة Supabase أولاً. | common | literal عربي | الملف غير محوَّل |
| lib/accountEmailChange.ts | 14 | أدخل بريدًا إلكترونيًا صحيحًا. | common | literal عربي | الملف غير محوَّل |
| lib/accountEmailChange.ts | 15 | هذا هو بريد حسابك الحالي. أدخل بريدًا مختلفًا. | common | literal عربي | الملف غير محوَّل |
| lib/accountEmailChange.ts | 16 | تعذر استخدام هذا البريد. جرّب بريدًا آخر. | common | literal عربي | الملف غير محوَّل |
| lib/accountEmailChange.ts | 18 | تجاوزت عدد المحاولات المسموح. انتظر قليلًا ثم أعد المحاولة. | common | literal عربي | الملف غير محوَّل |
| lib/accountEmailChange.ts | 20 | تعذر إرسال طلب تغيير البريد الآن. حاول مجددًا. | common | literal عربي | الملف غير محوَّل |
| lib/accountEmailChange.ts | 22 | أرسلنا رابط تأكيد إلى بريدك الحالي وإلى البريد الجديد. لن يتغيّر بريد الحساب قبل فتح الرابطين. | common | literal عربي | الملف غير محوَّل |
| lib/accountEmailChange.ts | 25 | انتهت صلاحية رابط تأكيد البريد أو استُخدم سابقاً. اطلب رابطاً جديداً. | common | literal عربي | الملف غير محوَّل |
| lib/accountLifecycle.ts | 18 | تم تعطيل الحساب مؤقتاً وإنهاء الجلسات الأخرى. سجّل الدخول مجدداً لإعادة تفعيله. | common | literal عربي | الملف غير محوَّل |
| lib/accountLifecycle.ts | 20 | تعذر تعطيل الحساب الآن. لم يتغيّر شيء؛ حاول مجددًا. | common | literal عربي | الملف غير محوَّل |
| lib/accountLifecycle.ts | 21 | تمت إعادة تفعيل الحساب. | common | literal عربي | الملف غير محوَّل |
| lib/accountLifecycle.ts | 22 | حذف | common | literal عربي | الملف غير محوَّل |
| lib/accountLifecycle.ts | 24 | تعذر حذف الحساب. لم يُحذف الحساب ولم تُحذف وسائطه؛ حاول مجددًا أو تواصل مع الدعم. | common | literal عربي | الملف غير محوَّل |
| lib/accountLifecycle.ts | 25 | تم حذف الحساب نهائياً وإدراج وسائطه في طابور الحذف. | common | literal عربي | الملف غير محوَّل |
| lib/accountLifecycle.ts | 83 | اكتب «${…}» للتأكيد. | common | ديناميكي (template) | الملف غير محوَّل |
| lib/accountLifecycle.ts | 83 | }» للتأكيد.` | common | literal عربي | الملف غير محوَّل |
| lib/accountMfa.ts | 17 | أكمل التحقق بخطوتين للمتابعة. | common | literal عربي | الملف غير محوَّل |
| lib/accountMfa.ts | 19 | التحقق بخطوتين مفعّل لكن لا يوجد عامل مؤكد. أعد تسجيل تطبيق المصادقة. | common | literal عربي | الملف غير محوَّل |
| lib/accountMfa.ts | 20 | الرمز غير صحيح أو انتهت صلاحيته. أدخل الرمز الحالي. | common | literal عربي | الملف غير محوَّل |
| lib/accountMfa.ts | 21 | تعذر الوصول إلى خدمة التحقق بخطوتين. حاول مجددًا. | common | literal عربي | الملف غير محوَّل |
| lib/accountMfa.ts | 22 | تم التحقق لكن تعذر تحديث الجلسة. أعد تحميل الصفحة ثم حاول مجددًا. | common | literal عربي | الملف غير محوَّل |
| lib/accountMfa.ts | 24 | فقدت جهاز المصادقة؟ لا توجد آلية استرداد تلقائية آمنة في التطبيق: تواصل مع الدعم لمراجعة الهوية قبل رفع الحظر. لا تُعطِّل الحماية بنفسك. | common | literal عربي | الملف غير محوَّل |
| lib/accountMfa.ts | 43 | تطبيق المصادقة | common | literal عربي | الملف غير محوَّل |
| lib/accountPhoneAlias.ts | 21 | رقم الهاتف غير صالح. أدخله محلياً (07XX XXX XXXX) أو بصيغة دولية تبدأ بـ +. | common | literal عربي | الملف غير محوَّل |
| lib/accountPhoneAlias.ts | 22 | هذا الرقم مستخدم في حساب آخر. استخدم رقماً مختلفاً. | common | literal عربي | الملف غير محوَّل |
| lib/accountPhoneAlias.ts | 24 | تعذر الوصول إلى رقم الدخول من الخادم. حاول بعد إعادة فتح التطبيق. | common | literal عربي | الملف غير محوَّل |
| lib/accountPhoneAlias.ts | 25 | رقم الهاتف أو كلمة المرور غير صحيحة. | common | literal عربي | الملف غير محوَّل |
| lib/accountPhoneAlias.ts | 26 | تجاوزت عدد المحاولات. انتظر قليلاً ثم أعد المحاولة. | common | literal عربي | الملف غير محوَّل |
| lib/accountSessions.ts | 15 | تعذر تحميل جلسات الحساب الآن. حاول مجددًا. | common | literal عربي | الملف غير محوَّل |
| lib/accountSessions.ts | 17 | تعذر تسجيل الخروج من الأجهزة الأخرى. حاول مجددًا. | common | literal عربي | الملف غير محوَّل |
| lib/accountSessions.ts | 19 | لا يمكن إبطال جلسة واحدة بعينها من هنا؛ تطبيق Supabase لا يوفر ذلك. الإجراء المتاح هو تسجيل الخروج من جميع الأجهزة الأخرى. | common | literal عربي | الملف غير محوَّل |
| lib/accountSessions.ts | 21 | تم تسجيل الخروج من جميع الأجهزة الأخرى، وجلستك الحالية ما زالت قائمة. | common | literal عربي | الملف غير محوَّل |
| lib/accountSessions.ts | 44 | جهاز غير معروف | common | literal عربي | الملف غير محوَّل |
| lib/accountSessions.ts | 56 | متصفح غير معروف | common | literal عربي | الملف غير محوَّل |
| lib/accountSessions.ts | 70 | نظام غير معروف | common | literal عربي | الملف غير محوَّل |
| lib/adRewardRules.ts | 19 | خدمة الربح المجاني غير متاحة حالياً. | common | literal عربي | الملف غير محوَّل |
| lib/adRewardRules.ts | 20 | خدمة الإعلان غير متوفرة الآن. حاول لاحقاً. | common | literal عربي | الملف غير محوَّل |
| lib/adRewardRules.ts | 21 | لم تُمنح موافقة الإعلانات بعد. اضبط خيارات الخصوصية ثم حاول. | common | literal عربي | الملف غير محوَّل |
| lib/adRewardRules.ts | 26 | تعذّر التحقق من موافقة الإعلانات الآن. أعد المحاولة. | common | literal عربي | الملف غير محوَّل |
| lib/adRewardRules.ts | 27 | تعذّر تحميل الإعلان. لم تُضف أي عملات. | common | literal عربي | الملف غير محوَّل |
| lib/adRewardRules.ts | 28 | لم يكتمل الإعلان. لم تُضف أي عملات. | common | literal عربي | الملف غير محوَّل |
| lib/adRewardRules.ts | 29 | لم يصل تأكيد الخادم بعد. لا تُضاف عملات قبل التأكيد. | common | literal عربي | الملف غير محوَّل |
| lib/adRewardRules.ts | 31 | تم تأكيد مكافأة هذه الجلسة مسبقاً. لم تُضف عملات جديدة. | common | literal عربي | الملف غير محوَّل |
| lib/adRewardRules.ts | 32 | يجب تسجيل الدخول للمشاركة. | common | literal عربي | الملف غير محوَّل |
| lib/adRewardRules.ts | 96 | حصلت على ${…} عملات مجانية بعد تأكيد الخادم. | common | ديناميكي (template) | الملف غير محوَّل |
| lib/adRewardRules.ts | 96 | } عملات مجانية بعد تأكيد الخادم.` | common | literal عربي | الملف غير محوَّل |
| lib/adRewardUi.ts | 25 | جارٍ التحقق من موافقة الإعلانات… | common | literal عربي | الملف غير محوَّل |
| lib/adRewardUi.ts | 26 | جارٍ إنشاء جلسة المكافأة… | common | literal عربي | الملف غير محوَّل |
| lib/adRewardUi.ts | 27 | جارٍ تحميل الإعلان… | common | literal عربي | الملف غير محوَّل |
| lib/adRewardUi.ts | 28 | جارٍ عرض الإعلان… | common | literal عربي | الملف غير محوَّل |
| lib/adRewardUi.ts | 29 | جارٍ التحقق من المكافأة بعد المشاهدة… | common | literal عربي | الملف غير محوَّل |
| lib/adRewardUi.ts | 34 | جارٍ تجهيز الإعلان… | common | literal عربي | الملف غير محوَّل |
| lib/adRewardUi.ts | 35 | جارٍ تجهيز الإعلان… | common | literal عربي | الملف غير محوَّل |
| lib/ads/adDiagnosticSanitize.ts | 10 | [محجوب] | ads | literal عربي | الملف غير محوَّل |
| lib/ads/adFailureDiagnostics.ts | 252 | رفض الموافقة (قرار صريح) | ads | literal عربي | الملف غير محوَّل |
| lib/ads/adFailureDiagnostics.ts | 253 | فشل قراءة الموافقة/التهيئة (فشل مؤقت) | ads | literal عربي | الملف غير محوَّل |
| lib/ads/adFailureDiagnostics.ts | 254 | مهلة انتظار SDK | ads | literal عربي | الملف غير محوَّل |
| lib/ads/adFailureDiagnostics.ts | 255 | فشل SDK الأصلي | ads | literal عربي | الملف غير محوَّل |
| lib/ads/adFailureDiagnostics.ts | 256 | نجاح التحميل دون ظهور فعلي | ads | literal عربي | الملف غير محوَّل |
| lib/ads/adFailureDiagnostics.ts | 257 | لا مخزون | ads | literal عربي | الملف غير محوَّل |
| lib/ads/adFailureDiagnostics.ts | 258 | لا مزوّد/وحدة | ads | literal عربي | الملف غير محوَّل |
| lib/ads/adFailureDiagnostics.ts | 259 | أُلغي الطلب | ads | literal عربي | الملف غير محوَّل |
| lib/ads/adFailureDiagnostics.ts | 260 | خطأ | ads | literal عربي | الملف غير محوَّل |
| lib/ads/adFailureDiagnostics.ts | 291 | الموضع: ${…} | ads | ديناميكي (template) | الملف غير محوَّل |
| lib/ads/adFailureDiagnostics.ts | 292 | المرحلة: ${…} | ads | ديناميكي (template) | الملف غير محوَّل |
| lib/ads/adFailureDiagnostics.ts | 295 | السبب: ${…} | ads | ديناميكي (template) | الملف غير محوَّل |
| lib/ads/adFailureDiagnostics.ts | 298 | مرحلة الموافقة: ${…} | ads | ديناميكي (template) | الملف غير محوَّل |
| lib/ads/adFailureDiagnostics.ts | 304 | المحاولة: ${…} | ads | ديناميكي (template) | الملف غير محوَّل |
| lib/ads/adFailureDiagnostics.ts | 305 | العملية: ${…} | ads | ديناميكي (template) | الملف غير محوَّل |
| lib/ads/adFailureDiagnostics.ts | 306 | بدأت: ${…} | ads | ديناميكي (template) | الملف غير محوَّل |
| lib/ads/adFailureDiagnostics.ts | 307 | المدة: ${…}ms | ads | ديناميكي (template) | الملف غير محوَّل |
| lib/ads/adFailureDiagnostics.ts | 308 | النتيجة: ${…} | ads | ديناميكي (template) | الملف غير محوَّل |
| lib/ads/adFailureDiagnostics.ts | 310 | العملية الأصلية معلّقة: ${…} | ads | ديناميكي (template) | الملف غير محوَّل |
| lib/ads/adFailureDiagnostics.ts | 310 | نعم | ads | literal عربي | الملف غير محوَّل |
| lib/ads/adFailureDiagnostics.ts | 310 | لا | ads | literal عربي | الملف غير محوَّل |
| lib/ads/adFailureDiagnostics.ts | 313 | حدث التحميل وصل: ${…} | ads | ديناميكي (template) | الملف غير محوَّل |
| lib/ads/adFailureDiagnostics.ts | 313 | نعم | ads | literal عربي | الملف غير محوَّل |
| lib/ads/adFailureDiagnostics.ts | 313 | لا | ads | literal عربي | الملف غير محوَّل |
| lib/ads/adFailureDiagnostics.ts | 315 | غير متوفر | ads | literal عربي | الملف غير محوَّل |
| lib/ads/adFailureDiagnostics.ts | 316 | غير متوفر | ads | literal عربي | الملف غير محوَّل |
| lib/ads/adFailureDiagnostics.ts | 317 | غير متوفرة | ads | literal عربي | الملف غير محوَّل |
| lib/ads/adFailureDiagnostics.ts | 319 | الرمز: ${…} | ads | ديناميكي (template) | الملف غير محوَّل |
| lib/ads/adFailureDiagnostics.ts | 320 | النطاق: ${…} | ads | ديناميكي (template) | الملف غير محوَّل |
| lib/ads/adFailureDiagnostics.ts | 321 | الرسالة: ${…} | ads | ديناميكي (template) | الملف غير محوَّل |
| lib/ads/adFailureDiagnostics.ts | 324 | الخطأ الخام: ${…} | ads | ديناميكي (template) | الملف غير محوَّل |
| lib/ads/diagnostics.ts | 114 | الويب | ads | literal عربي | الملف غير محوَّل |
| lib/ads/diagnostics.ts | 146 | غير مدعومة على الويب | ads | literal عربي | الملف غير محوَّل |
| lib/ads/diagnostics.ts | 147 | Banner عمودي (GAM) | ads | literal عربي | الملف غير محوَّل |
| lib/ads/diagnostics.ts | 147 | Native (GAM في التدفق) | ads | literal عربي | الملف غير محوَّل |
| lib/ads/diagnostics.ts | 150 | غير مدعومة على الأجهزة | ads | literal عربي | الملف غير محوَّل |
| lib/ads/diagnostics.ts | 151 | Interstitial (ملء الشاشة) | ads | literal عربي | الملف غير محوَّل |
| lib/ads/diagnostics.ts | 153 | Banner متكيّف | ads | literal عربي | الملف غير محوَّل |
| lib/ads/diagnostics.ts | 256 | غير مدعومة | ads | literal عربي | الملف غير محوَّل |
| lib/ads/diagnostics.ts | 271 | مفعّل على ${…} — وحدة هذا الموضع مضبوطة | ads | ديناميكي (template) | الملف غير محوَّل |
| lib/ads/diagnostics.ts | 271 | } — وحدة هذا الموضع مضبوطة` | ads | literal عربي | الملف غير محوَّل |
| lib/ads/diagnostics.ts | 273 | موقوف — المفتاح العام أو مفتاح الموضع مغلق | ads | literal عربي | الملف غير محوَّل |
| lib/ads/diagnostics.ts | 276 | غير مدعوم على iOS في هذا الإصدار — Reels Native داخل التسلسل على Android وحده | ads | literal عربي | الملف غير محوَّل |
| lib/ads/diagnostics.ts | 279 | غير مدعوم على هذه المنصة — Reels Native داخل التسلسل | ads | literal عربي | الملف غير محوَّل |
| lib/ads/diagnostics.ts | 281 | غير مدعوم في هذا الإصدار | ads | literal عربي | الملف غير محوَّل |
| lib/ads/diagnostics.ts | 284 | وحدة غير مضبوطة — بلا معرّف شبكة/وحدة ويب | ads | literal عربي | الملف غير محوَّل |
| lib/ads/diagnostics.ts | 285 | وحدة غير مضبوطة — بلا معرّف وحدة AdMob | ads | literal عربي | الملف غير محوَّل |
| lib/ads/diagnostics.ts | 287 | إعداد ناقص — إعدادات الخادم لم تُقرأ | ads | literal عربي | الملف غير محوَّل |
| lib/ads/diagnostics.ts | 298 | مفعّل على الويب — شبكة GAM ووحدة البانر الأفقي 320×50 مضبوطتان | ads | literal عربي | الملف غير محوَّل |
| lib/ads/diagnostics.ts | 300 | مفعّل على ${…} — وحدة البانر الأصلية (Small 120) مضبوطة | ads | ديناميكي (template) | الملف غير محوَّل |
| lib/ads/diagnostics.ts | 300 | } — وحدة البانر الأصلية (Small 120) مضبوطة` | ads | literal عربي | الملف غير محوَّل |
| lib/ads/diagnostics.ts | 303 | وحدة غير مضبوطة على الويب — بلا شبكة GAM أو بلا وحدة بانر ويب، ولا مساحة محجوزة | ads | literal عربي | الملف غير محوَّل |
| lib/ads/diagnostics.ts | 305 | وحدة غير مضبوطة على ${…} — بلا معرّف وحدة بانر، ولا مساحة محجوزة | ads | ديناميكي (template) | الملف غير محوَّل |
| lib/ads/diagnostics.ts | 305 | } — بلا معرّف وحدة بانر، ولا مساحة محجوزة` | ads | literal عربي | الملف غير محوَّل |
| lib/ads/diagnostics.ts | 307 | غير مدعوم — بانر وسم الشعبية على Android وiOS (AdMob) والويب (GAM) | ads | literal عربي | الملف غير محوَّل |
| lib/ads/nativeFeed.ts | 64 | [محجوب] | ads | literal عربي | الملف غير محوَّل |
| lib/ads/nativeFeed.ts | 87 | [محجوب] | ads | literal عربي | الملف غير محوَّل |
| lib/ads/nativeFeed.ts | 89 | [محجوب] | ads | literal عربي | الملف غير محوَّل |
| lib/ads/nativeFeed.ts | 93 | [محجوب] | ads | literal عربي | الملف غير محوَّل |
| lib/ads/nativeFeed.ts | 95 | [محجوب] | ads | literal عربي | الملف غير محوَّل |
| lib/apiBase.ts | 224 | العنوان ليس https | common | literal عربي | الملف غير محوَّل |
| lib/apiBase.ts | 225 | العنوان غير صالح (بلا مضيف صالح) | common | literal عربي | الملف غير محوَّل |
| lib/apiBase.ts | 226 | عنوان خدمة الـAPI غير مضبوط لهذا البناء: ${…}. | common | ديناميكي (template) | الملف غير محوَّل |
| lib/apiBase.ts | 227 | اضبط ${…} على عنوان خدمة الـAPI (https فقط، بلا شرطة مائلة أخيرة)، | common | ديناميكي (template) | الملف غير محوَّل |
| lib/apiBase.ts | 227 | } على عنوان خدمة الـAPI (https فقط، بلا شرطة مائلة أخيرة)، ` | common | literal عربي | الملف غير محوَّل |
| lib/apiBase.ts | 228 | أو أعد بناء التطبيق بالعنوان المؤكَّد. | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 25 | المنشورات | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 26 | الإعجاب | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 27 | التعليقات | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 28 | إعجاب التعليق | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 29 | تقييم التعليق | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 30 | المنشورات المحفوظة | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 31 | المنشورات المحفوظة | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 32 | إعادة النشر | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 33 | القصص | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 34 | إعجاب القصة | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 35 | الملف الشخصي | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 36 | الإشعارات | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 37 | الرسائل | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 38 | المتابعة | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 39 | طلبات المتابعة | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 43 | تحميل | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 44 | حفظ | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 45 | حفظ | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 46 | تعديل | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 47 | حذف | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 107 | تعذر إتمام العملية. حاول مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 138 | تعذر إتمام العملية. حاول مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 153 | بيانات ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/appErrors.ts | 156 | فشل ${…} ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/appErrors.ts | 157 | تعذر ${…} ${…}. حاول مرة أخرى. | common | ديناميكي (template) | الملف غير محوَّل |
| lib/appErrors.ts | 157 | }. حاول مرة أخرى.` | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 235 | فشل حذف الوسائط | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 237 | فشل تحميل الوسائط | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 239 | فشل رفع الوسائط | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 240 | فشل تنفيذ عملية التخزين (${…}) | common | ديناميكي (template) | الملف غير محوَّل |
| lib/appErrors.ts | 242 | تعذر حذف ملف الوسائط. | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 244 | تعذر رفع ملف الوسائط. حاول مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 245 | تعذر الوصول إلى ملف الوسائط. | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 301 | فشل تنفيذ الإجراء ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/appErrors.ts | 302 | تعذر إتمام إجراء قاعدة البيانات. حاول مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 340 | فشل تشغيل ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/appErrors.ts | 341 | تعذر إتمام العملية عن طريق الخدمة. حاول مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 366 | فشل التحقق من هوية المستخدم | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 366 | تعذر التحقق من هوية المستخدم. | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 367 | فشل استعادة جلسة المستخدم | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 367 | تعذر استعادة جلسة الحساب. | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 368 | فشل تسجيل الدخول | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 368 | تعذر تسجيل الدخول. تحقق من بيانات الحساب. | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 369 | فشل إنشاء الحساب | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 369 | تعذر إنشاء الحساب. حاول مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 370 | فشل تسجيل الخروج | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 370 | تعذر تسجيل الخروج بأمان. | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 371 | فشل تحديث الحساب | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 371 | تعذر تحديث بيانات الحساب. | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 372 | فشل إرسال رابط إعادة تعيين كلمة المرور | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 372 | تعذر إرسال رابط إعادة تعيين كلمة المرور. | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 373 | فشل التحقق من رمز الحساب | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 373 | تعذر التحقق من رمز الحساب. | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 374 | فشل تحديث جلسة المستخدم | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 374 | تعذر تحديث جلسة الحساب. | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 375 | فشل استعادة جلسة المستخدم | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 375 | تعذر استعادة جلسة الحساب. | common | literal عربي | الملف غير محوَّل |
| lib/appErrors.ts | 386 | فشل تنفيذ مصادقة Supabase (${…}) | common | ديناميكي (template) | الملف غير محوَّل |
| lib/appErrors.ts | 387 | تعذر إتمام التحقق من الحساب. حاول مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| lib/appShared.ts | 21 | عضو جديد | common | literal عربي | الملف غير محوَّل |
| lib/appShared.ts | 22 | عضو آني | common | literal عربي | الملف غير محوَّل |
| lib/appShared.ts | 23 | مستخدم | common | literal عربي | الملف غير محوَّل |
| lib/appShared.ts | 24 | مستخدم جديد | common | literal عربي | الملف غير محوَّل |
| lib/appShared.ts | 25 | مستخدم آني | common | literal عربي | الملف غير محوَّل |
| lib/authGate.ts | 46 | تعذر تحميل ملفك الشخصي، ولا يمكن فتح التطبيق قبل تحميله. تحقق من اتصالك ثم أعد المحاولة. | common | literal عربي | الملف غير محوَّل |
| lib/authGate.ts | 47 | إعادة المحاولة | common | literal عربي | الملف غير محوَّل |
| lib/authGate.ts | 48 | تسجيل الخروج | common | literal عربي | الملف غير محوَّل |
| lib/authGate.ts | 49 | جارٍ تحميل حسابك… | common | literal عربي | الملف غير محوَّل |
| lib/chatVideo.ts | 83 | الملف المختار ليس فيديو. اختر مقطع فيديو من الجهاز. | common | literal عربي | الملف غير محوَّل |
| lib/chatVideo.ts | 85 | تعذر قياس مدة المقطع. اختر مقطعاً آخر — لم يُرفع أي ملف (المدة إلزامية قبل الرفع وبعده). | common | literal عربي | الملف غير محوَّل |
| lib/chatVideo.ts | 87 | مدة المقطع تتجاوز ${…} ثانية. اختر مقطعاً أقصر — لم يُرفع أي ملف. | common | ديناميكي (template) | الملف غير محوَّل |
| lib/chatVideo.ts | 87 | } ثانية. اختر مقطعاً أقصر — لم يُرفع أي ملف.` | common | literal عربي | الملف غير محوَّل |
| lib/chatVideo.ts | 89 | حجم المقطع يتجاوز ${…} ميغابايت. اختر مقطعاً أصغر — لم يُرفع أي ملف. | common | ديناميكي (template) | الملف غير محوَّل |
| lib/chatVideo.ts | 89 | } ميغابايت. اختر مقطعاً أصغر — لم يُرفع أي ملف.` | common | literal عربي | الملف غير محوَّل |
| lib/chatVideo.ts | 91 | تعذر الحفاظ على صوت المقطع أثناء الضغط. لم يُرفع فيديو صامت. جرّب مقطعاً آخر أو أعد المحاولة. | common | literal عربي | الملف غير محوَّل |
| lib/chatVideo.ts | 93 | تعذر التحقق من المسار الصوتي للمقطع بعد الضغط. لم يُرفع أي ملف — أعد المحاولة أو اختر مقطعاً آخر. | common | literal عربي | الملف غير محوَّل |
| lib/chatVideo.ts | 95 | تعذر قراءة مدة المقطع أو أبعاده بعد الضغط. لم يُرفع أي ملف — أعد المحاولة أو اختر مقطعاً آخر. | common | literal عربي | الملف غير محوَّل |
| lib/chatVideo.ts | 97 | تعذر ضغط المقطع على هذا الجهاز${…}. لم يُرفع الملف الأصلي بصمت — جرّب مقطعاً أقصر أو متصفحاً حديثاً. | common | ديناميكي (template) | الملف غير محوَّل |
| lib/chatVideo.ts | 97 | }. لم يُرفع الملف الأصلي بصمت — جرّب مقطعاً أقصر أو متصفحاً حديثاً.` | common | literal عربي | الملف غير محوَّل |
| lib/chatVideo.ts | 163 | fps غير مقاس | common | literal عربي | الملف غير محوَّل |
| lib/chatVideo.ts | 164 | فيديو المحادثة: ${…}→${…}B | common | ديناميكي (template) | الملف غير محوَّل |
| lib/chatVideo.ts | 165 | }% توفير) في ${ | common | literal عربي | الملف غير محوَّل |
| lib/chatVideo.ts | 166 | }، ` | common | literal عربي | الملف غير محوَّل |
| lib/chatVideo.ts | 167 | الصوت ${…}→${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/chatVideo.ts | 167 | موجود | common | literal عربي | الملف غير محوَّل |
| lib/chatVideo.ts | 167 | غائب | common | literal عربي | الملف غير محوَّل |
| lib/chatVideo.ts | 167 | موجود | common | literal عربي | الملف غير محوَّل |
| lib/chatVideo.ts | 167 | غائب | common | literal عربي | الملف غير محوَّل |
| lib/chatVideo.ts | 177 | أنت: أرسلت فيديو | common | literal عربي | الملف غير محوَّل |
| lib/chatVideo.ts | 177 | أرسل فيديو | common | literal عربي | الملف غير محوَّل |
| lib/chatVideo.ts | 182 | فيديو | common | literal عربي | الملف غير محوَّل |
| lib/chatVideoCompression.ts | 63 | المسار الصوتي | common | literal عربي | الملف غير محوَّل |
| lib/chatVideoCompression.ts | 65 | يتجاوز | common | literal عربي | الملف غير محوَّل |
| lib/chatVideoSend.ts | 118 | تعذر تجهيز الفيديو — لم يُرفع أي ملف. | common | literal عربي | الملف غير محوَّل |
| lib/chatVideoSend.ts | 209 | تعذر تجهيز الفيديو — لم يُرفع أي ملف. | common | literal عربي | الملف غير محوَّل |
| lib/deviceTokens.ts | 42 | متصفح | common | literal عربي | الملف غير محوَّل |
| lib/deviceTokens.ts | 101 | لم يُصدر Firebase رمزاً لهذا الجهاز. | common | literal عربي | الملف غير محوَّل |
| lib/deviceTokens.ts | 102 | رمز الجهاز غير صالح. | common | literal عربي | الملف غير محوَّل |
| lib/deviceTokens.ts | 104 | منصة الجهاز غير معروفة. | common | literal عربي | الملف غير محوَّل |
| lib/deviceTokens.ts | 106 | مزوّد الإشعارات غير معروف. | common | literal عربي | الملف غير محوَّل |
| lib/errorRedaction.ts | 12 | [محذوف] | common | literal عربي | الملف غير محوَّل |
| lib/fontPreferences.ts | 32 | آني | common | literal عربي | الملف غير محوَّل |
| lib/fontPreferences.ts | 38 | آني | common | literal عربي | الملف غير محوَّل |
| lib/fontPreferences.ts | 44 | آني | common | literal عربي | الملف غير محوَّل |
| lib/fontPreferences.ts | 50 | آني | common | literal عربي | الملف غير محوَّل |
| lib/fontPreferences.ts | 56 | آني | common | literal عربي | الملف غير محوَّل |
| lib/fontPreferences.ts | 62 | آني | common | literal عربي | الملف غير محوَّل |
| lib/fontPreferences.ts | 68 | آني | common | literal عربي | الملف غير محوَّل |
| lib/fontPreferences.ts | 74 | آني | common | literal عربي | الملف غير محوَّل |
| lib/fontPreferences.ts | 80 | آني | common | literal عربي | الملف غير محوَّل |
| lib/fontPreferences.ts | 86 | آني | common | literal عربي | الملف غير محوَّل |
| lib/fontPreferences.ts | 92 | آني | common | literal عربي | الملف غير محوَّل |
| lib/fontPreferences.ts | 98 | آني | common | literal عربي | الملف غير محوَّل |
| lib/fontPreferences.ts | 104 | آني | common | literal عربي | الملف غير محوَّل |
| lib/fontPreferences.ts | 351 | آني | common | literal عربي | الملف غير محوَّل |
| lib/gifts.ts | 120 | فشل إرسال الهدية. | gifts | literal عربي | الملف غير محوَّل |
| lib/gifts.ts | 125 | تعذّر تأكيد الإرسال. أعد المحاولة. | gifts | literal عربي | الملف غير محوَّل |
| lib/gifts.ts | 131 | استجابة غير صالحة من الخادم. أعد المحاولة. | gifts | literal عربي | الملف غير محوَّل |
| lib/gifts.ts | 436 | لا يمكن إهداء نفسك. | gifts | literal عربي | الملف غير محوَّل |
| lib/gifts.ts | 440 | اتصال قاعدة البيانات غير متاح. | gifts | literal عربي | الملف غير محوَّل |
| lib/gifts.ts | 461 | تعذّر الاتصال بالخادم. أعد المحاولة. | gifts | literal عربي | الملف غير محوَّل |
| lib/gifts.ts | 507 | خدمة شحن الرصيد غير متاحة حالياً. يرجى الانتظار حتى اكتمال تكامل مزود الدفع. | gifts | literal عربي | الملف غير محوَّل |
| lib/globalErrorStore.ts | 73 | غير مصنَّف | common | literal عربي | الملف غير محوَّل |
| lib/globalErrorStore.ts | 102 | خطأ غير مُعرَّف | common | literal عربي | الملف غير محوَّل |
| lib/globalErrorStore.ts | 171 | تقرير أخطاء آني الشامل — كامل | common | literal عربي | الملف غير محوَّل |
| lib/globalErrorStore.ts | 172 | ختم الواجهة: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/globalErrorStore.ts | 173 | إصدار الخادم: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/globalErrorStore.ts | 173 | غير معروف | common | literal عربي | الملف غير محوَّل |
| lib/globalErrorStore.ts | 174 | عدد الأخطاء المسجلة: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/globalErrorStore.ts | 177 | الوقت: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/globalErrorStore.ts | 178 | الشاشة: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/globalErrorStore.ts | 179 | الهدف: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/globalErrorStore.ts | 180 | الرمز: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/globalErrorStore.ts | 181 | الرسالة: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/globalErrorStore.ts | 182 | التفاصيل: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/globalErrorStore.ts | 183 | التلميح: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/globalErrorStore.ts | 185 | لا توجد أخطاء مسجلة في هذه الجلسة. | common | literal عربي | الملف غير محوَّل |
| lib/globalErrorStore.ts | 187 | المتصفح: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/globalErrorStore.ts | 217 | خطأ خارجي (سكربت خارجي عبر المصادر — غير معطِّل) | common | literal عربي | الملف غير محوَّل |
| lib/globalErrorStore.ts | 218 | خطأ غير معالج في التطبيق | common | literal عربي | الملف غير محوَّل |
| lib/globalErrorStore.ts | 219 | (داخلي) | common | literal عربي | الملف غير محوَّل |
| lib/globalErrorStore.ts | 222 | Script error. (مُجهَّل المصدر — لا تفاصيل متاحة له من المتصفح) | common | literal عربي | الملف غير محوَّل |
| lib/globalErrorStore.ts | 228 | عملية غير مكتملة (Promise) | common | literal عربي | الملف غير محوَّل |
| lib/globalErrorStore.ts | 229 | (داخلي) | common | literal عربي | الملف غير محوَّل |
| lib/interactions/commentWrites.ts | 18 | لا يمكن نشر التعليق دون الاتصال بقاعدة البيانات | common | toast/alert | الملف غير محوَّل |
| lib/interactions/commentWrites.ts | 31 | تم نشر التعليق | common | toast/alert | الملف غير محوَّل |
| lib/interactions/commentWrites.ts | 35 | تعذر نشر التعليق، حاول مرة أخرى | common | toast/alert | الملف غير محوَّل |
| lib/interactions/commentWrites.ts | 49 | لا يمكن حذف التعليق دون الاتصال بقاعدة البيانات | common | toast/alert | الملف غير محوَّل |
| lib/interactions/commentWrites.ts | 65 | تعذر حذف التعليق | common | toast/alert | الملف غير محوَّل |
| lib/interactions/commentWrites.ts | 69 | تم حذف التعليق | common | toast/alert | الملف غير محوَّل |
| lib/interactions/commentWrites.ts | 72 | تعذر حذف التعليق | common | toast/alert | الملف غير محوَّل |
| lib/interactions/comments.ts | 336 | الاتصال بقاعدة البيانات غير متاح | common | literal عربي | الملف غير محوَّل |
| lib/interactions/comments.ts | 353 | تعذر تحميل التعليقات | common | literal عربي | الملف غير محوَّل |
| lib/interactions/comments.ts | 368 | تعذر تحميل التعليقات | common | literal عربي | الملف غير محوَّل |
| lib/interactions/comments.ts | 464 | } — ستتم إعادة الاشتراك تلقائياً.` | common | literal عربي | الملف غير محوَّل |
| lib/interactions/mutations.ts | 40 | تعذر حفظ الإعجاب، تحقق من الاتصال وحاول مجدداً | common | toast/alert | الملف غير محوَّل |
| lib/interactions/mutations.ts | 51 | تعذر حفظ الإعجاب، تحقق من الاتصال وحاول مجدداً | common | toast/alert | الملف غير محوَّل |
| lib/interactions/mutations.ts | 80 | تم الحفظ على هذا الجهاز فقط (قاعدة البيانات غير مهيأة) | common | toast/alert | الملف غير محوَّل |
| lib/interactions/mutations.ts | 106 | تم حفظ المنشور على هذا الجهاز. | common | toast/alert | الملف غير محوَّل |
| lib/interactions/mutations.ts | 111 | تعذر حفظ المنشور، حاول مرة أخرى | common | toast/alert | الملف غير محوَّل |
| lib/interactions/mutations.ts | 117 | تم حفظ المنشور في المحفوظات | common | literal عربي | الملف غير محوَّل |
| lib/interactions/mutations.ts | 117 | تمت إزالة المنشور من المحفوظات | common | literal عربي | الملف غير محوَّل |
| lib/interactions/mutations.ts | 152 | تعذر إعادة النشر: لا يوجد اتصال بقاعدة البيانات | common | toast/alert | الملف غير محوَّل |
| lib/interactions/mutations.ts | 184 | تعذر حفظ إعادة النشر: جدول reposts غير موجود في قاعدة البيانات. طبّق ترحيلات التفاعلات. | common | literal عربي | الملف غير محوَّل |
| lib/interactions/mutations.ts | 186 | تعذر حفظ إعادة النشر: لا تملك صلاحية كتابة سجل إعادة النشر. | common | literal عربي | الملف غير محوَّل |
| lib/interactions/mutations.ts | 187 | تعذر حفظ إعادة النشر في قاعدة البيانات، حاول مرة أخرى | common | literal عربي | الملف غير محوَّل |
| lib/interactions/mutations.ts | 198 | تمت إعادة نشر المنشور | common | literal عربي | الملف غير محوَّل |
| lib/interactions/mutations.ts | 198 | تمت إزالة إعادة النشر | common | literal عربي | الملف غير محوَّل |
| lib/interactions/mutations.ts | 231 | منشور ${…} على آني | common | ديناميكي (template) | الملف غير محوَّل |
| lib/interactions/mutations.ts | 231 | } على آني` | common | literal عربي | الملف غير محوَّل |
| lib/interactions/mutations.ts | 272 | تعذر حفظ عدّاد المشاركة، حاول مرة أخرى | common | toast/alert | الملف غير محوَّل |
| lib/interactions/saved.ts | 85 | تعذر تحميل المحفوظات | common | literal عربي | الملف غير محوَّل |
| lib/mediaAccess.ts | 755 | [media] عنوان خدمة الـAPI غير مضبوط لهذا البناء | common | literal عربي | الملف غير محوَّل |
| lib/mediaAccess.ts | 809 | [media] استجابة توقيع ImageKit بلا رابط | common | literal عربي | الملف غير محوَّل |
| lib/mediaAccess.ts | 816 | [media] تعذر توقيع رابط ImageKit | common | literal عربي | الملف غير محوَّل |
| lib/mediaAccess.ts | 827 | [media] فشل طلب توقيع ImageKit | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 29 | الرفع إلى ImageKit | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 30 | الرفع إلى ImageKit (مسار بديل عبر الخادم) | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 31 | جلب توقيع ImageKit | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 32 | الحفظ في قاعدة البيانات (نشر القصة) | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 33 | فشل نشر القصة (من كود النشر) | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 34 | سجل الرفع (media_upload_ledger) | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 35 | عملية شبكة أخرى | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 101 | خطأ شبكي: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 121 | خطأ شبكي: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 180 | الرفع إلى ImageKit | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 181 | جلب توقيع ImageKit | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 182 | الحفظ في قاعدة البيانات (نشر القصة) | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 183 | سجل الرفع (media_upload_ledger) | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 184 | عملية شبكة أخرى | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 197 | غير رقمي ("${…}") — ImageKit يتوقع ثوانٍ unix | common | ديناميكي (template) | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 197 | }") — ImageKit يتوقع ثوانٍ unix` | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 199 | 10 خانات (ثوانٍ unix) — صحيح | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 200 | 13 خانة (مللي ثانية!) — ImageKit يتوقع ثوانٍ (10 خانات) | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 201 | } خانة — ImageKit يتوقع ثوانٍ unix (10 خانات)` | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 271 | }… (مقصوص)` | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 324 | جلب توقيع ImageKit | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 329 | الوسائط — ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 481 | فشل شبكي (لا استجابة من الخادم) | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 495 | جلب توقيع ImageKit | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 516 | (داخلي) | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 531 | نشر القصص — ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 531 | فشل نشر القصة (من كود النشر) | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 531 | المرحلة غير محددة | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 543 | فشل نشر القصة (من كود النشر) | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 544 | الرفع إلى ImageKit | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 548 | فشل نشر القصة (من كود النشر) | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 549 | الرفع إلى ImageKit (مسار بديل عبر الخادم) | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 553 | فشل نشر القصة (من كود النشر) | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 554 | جلب توقيع ImageKit | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 560 | فشل نشر القصة (من كود النشر) | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 561 | الحفظ في قاعدة البيانات (نشر القصة) | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 584 | الحفظ في قاعدة البيانات (نشر القصة) | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 587 | فشل شبكي (لا استجابة) | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 591 | غير معروف | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 592 | } بايت` | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 593 | } كيلوبايت` | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 594 | } ميغابايت` | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 600 | جلب توقيع ImageKit | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 611 | موجود (${…}…) | common | ديناميكي (template) | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 611 | فارغ/مفقود! | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 612 | موجود (${…}…) | common | ديناميكي (template) | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 612 | فارغ/مفقود! | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 613 | موجود = ${…} → ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 613 | فارغ/مفقود! | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 614 | موجود (طوله ${…}) | common | ديناميكي (template) | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 614 | فارغ/مفقود! | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 616 | الملف: ${…} — ${…}${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 616 | نوع غير معروف | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 616 | — الاسم: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 624 | تشخيص وسائط آني — تقرير خطأ | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 625 | ختم البناء: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 626 | الوقت: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 627 | المرحلة: [${…}] | common | ديناميكي (template) | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 628 | الرابط: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 629 | الطريقة: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 630 | كود الحالة: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 631 | خطأ الشبكة: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 632 | الرسالة الخام: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 635 | معاملات هذا الطلب: | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 640 | آخر جلب توقيع (${…} ثانية قبل الفشل): | common | ديناميكي (template) | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 640 | } ثانية قبل الفشل):` | common | literal عربي | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 641 | كود الحالة: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/mediaDiagnostics.ts | 645 | المتصفح: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/mediaFailure.ts | 11 | تعذّر تحميل الوسائط | common | literal عربي | الملف غير محوَّل |
| lib/mediaFailure.ts | 14 | اضغط لإعادة المحاولة. | common | literal عربي | الملف غير محوَّل |
| lib/messagesPartnerSuspension.ts | 16 | هذا الحساب معطّل | messages | literal عربي | الملف غير محوَّل |
| lib/messagesReportTarget.ts | 21 | الرسالة لم تعد متاحة لهذا الحساب. حدّث المحادثة وحاول مرة أخرى. | messages | literal عربي | الملف غير محوَّل |
| lib/messagesReportTarget.ts | 24 | لا يمكن الإبلاغ عن رسائلك. اختر رسالة واردة من الطرف الآخر. | messages | literal عربي | الملف غير محوَّل |
| lib/messagesReportTarget.ts | 28 | تعذر الإرسال: دالة الإبلاغ عن الرسائل غير موجودة في قاعدة البيانات. طبّق تحديث تفاعلات الرسائل. | messages | literal عربي | الملف غير محوَّل |
| lib/messagesReportTarget.ts | 31 | تعذر إرسال البلاغ. تحقق من الاتصال وحاول مرة أخرى. | messages | literal عربي | الملف غير محوَّل |
| lib/messagesVoiceServer.ts | 105 | [messages] خدمة تحويل الصوت لا تُعيد JSON — المسار غير منشور على هذا المضيف | messages | literal عربي | الملف غير محوَّل |
| lib/messagesVoiceServer.ts | 106 | أو /api غير موجّه إلى خدمة الـAPI. أضف API_PROXY_TARGET في إعدادات نشر الواجهة (Netlify). | messages | literal عربي | الملف غير محوَّل |
| lib/mfaGateController.ts | 69 | تعذر التحقق من حالة الحماية. أعد تحميل التطبيق، وإذا تكرر فسجّل الخروج وادخل مجددًا. | common | literal عربي | الملف غير محوَّل |
| lib/mfaGateReader.ts | 68 | تطبيق المصادقة | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocation.ts | 126 | تعذر تحديد الموقع. | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocation.ts | 129 | تم رفض إذن الوصول إلى الموقع. | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocation.ts | 132 | الموقع غير متاح حالياً. | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocation.ts | 135 | انتهت مهلة تحديد الموقع. | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocation.ts | 158 | إعدادات الاتصال بقاعدة البيانات غير مكتملة. | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocation.ts | 167 | فشل حفظ الموقع. | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocation.ts | 196 | فشل حفظ مفتاح الظهور. | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocation.ts | 200 | لم يؤكد الخادم حفظ مفتاح الظهور. | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocation.ts | 203 | لم يطابق الخادم قيمة مفتاح الظهور المطلوبة. | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocation.ts | 217 | إعدادات الاتصال بقاعدة البيانات غير مكتملة. | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocation.ts | 219 | تعذر تحديد الحساب. | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocation.ts | 293 | إعدادات الاتصال بقاعدة البيانات غير مكتملة. | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocation.ts | 301 | فشل قراءة الموقع. | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocation.ts | 328 | إعدادات الاتصال بقاعدة البيانات غير مكتملة. | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocation.ts | 335 | فشل تحديد المنطقة. | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocation.ts | 374 | إعدادات الاتصال بقاعدة البيانات غير مكتملة. | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocation.ts | 383 | فشل تحميل الأشخاص القريبين. | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocation.ts | 424 | إعدادات الاتصال بقاعدة البيانات غير مكتملة. | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocation.ts | 431 | فشل تحميل المحافظات. | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocation.ts | 448 | إعدادات الاتصال بقاعدة البيانات غير مكتملة. | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocation.ts | 456 | فشل تحميل الأقضية. | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocation.ts | 473 | إعدادات الاتصال بقاعدة البيانات غير مكتملة. | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocation.ts | 481 | فشل تحميل النواحي. | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocationFlow.ts | 13 | السماح بتحديد موقعي | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocationFlow.ts | 14 | إعادة المحاولة | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocationFlow.ts | 17 | تم رفض إذن الموقع. اسمح بالوصول إلى الموقع من إعدادات المتصفح أو النظام ثم أعد المحاولة. | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocationFlow.ts | 19 | خدمة الموقع في الهاتف متوقفة. فعّلها من إعدادات الموقع أو اختر منطقتك يدوياً. | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocationFlow.ts | 21 | الموقع غير متاح حالياً. تأكد من تشغيل GPS ثم أعد المحاولة. | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocationFlow.ts | 23 | انتهت مهلة تحديد الموقع. تأكد من تشغيل GPS ثم أعد المحاولة. | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocationFlow.ts | 25 | تعذر حفظ موقعك في حسابك. تحقق من الاتصال ثم أعد المحاولة. | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocationFlow.ts | 27 | تعذر تحديد موقعك. أعد المحاولة أو اختر منطقتك يدوياً. | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocationPolicy.ts | 247 | الأقضية | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocationPolicy.ts | 247 | المحافظات | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocationPolicy.ts | 252 | كل ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/nearbyLocationPolicy.ts | 334 | لا أحد | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocationPolicy.ts | 335 | شخص واحد | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocationPolicy.ts | 336 | شخصان | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocationPolicy.ts | 337 | } أشخاص` | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocationPolicy.ts | 338 | } شخصاً` | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocationPolicy.ts | 348 | هذا المتصفح لا يدعم تحديد الموقع. اختر منطقتك يدوياً. | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocationPolicy.ts | 349 | جارٍ تحديد موقعك… | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocationPolicy.ts | 360 | تعذر تحديد موقعك. اختر منطقتك يدوياً. | common | literal عربي | الملف غير محوَّل |
| lib/nearbyLocationPolicy.ts | 364 | جارٍ تجهيز الموقع… | common | literal عربي | الملف غير محوَّل |
| lib/notificationCopy.ts | 11 | أعجب بمنشورك | notifications | literal عربي | الملف غير محوَّل |
| lib/notificationCopy.ts | 12 | أعجب بمنشورك | notifications | literal عربي | الملف غير محوَّل |
| lib/notificationCopy.ts | 13 | أعجب بقصتك | notifications | literal عربي | الملف غير محوَّل |
| lib/notificationCopy.ts | 14 | علّق على منشورك | notifications | literal عربي | الملف غير محوَّل |
| lib/notificationCopy.ts | 15 | رد على تعليقك | notifications | literal عربي | الملف غير محوَّل |
| lib/notificationCopy.ts | 16 | أشار إليك | notifications | literal عربي | الملف غير محوَّل |
| lib/notificationCopy.ts | 17 | أعاد نشر منشورك | notifications | literal عربي | الملف غير محوَّل |
| lib/notificationCopy.ts | 18 | بدأ بمتابعتك | notifications | literal عربي | الملف غير محوَّل |
| lib/notificationCopy.ts | 19 | بدأ بمتابعتك | notifications | literal عربي | الملف غير محوَّل |
| lib/notificationCopy.ts | 20 | بدأ بمتابعتك | notifications | literal عربي | الملف غير محوَّل |
| lib/notificationCopy.ts | 21 | بدأ بمتابعتك | notifications | literal عربي | الملف غير محوَّل |
| lib/notificationCopy.ts | 22 | أرسل إليك طلب متابعة | notifications | literal عربي | الملف غير محوَّل |
| lib/notificationCopy.ts | 23 | وافق على طلب متابعتك | notifications | literal عربي | الملف غير محوَّل |
| lib/notificationCopy.ts | 24 | رد على قصتك | notifications | literal عربي | الملف غير محوَّل |
| lib/notificationCopy.ts | 25 | أشار إليك في قصته | notifications | literal عربي | الملف غير محوَّل |
| lib/notificationCopy.ts | 26 | شاهد قصتك | notifications | literal عربي | الملف غير محوَّل |
| lib/notificationCopy.ts | 27 | أرسل إليك رسالة | notifications | literal عربي | الملف غير محوَّل |
| lib/notificationCopy.ts | 28 | أرسل إليك رسالة | notifications | literal عربي | الملف غير محوَّل |
| lib/notificationCopy.ts | 29 | اتصل بك | notifications | literal عربي | الملف غير محوَّل |
| lib/notificationCopy.ts | 30 | اتصل بك | notifications | literal عربي | الملف غير محوَّل |
| lib/notificationCopy.ts | 54 | أعجب بتعليقك | notifications | literal عربي | الملف غير محوَّل |
| lib/notificationCopy.ts | 56 | نشاط جديد على حسابك | notifications | literal عربي | الملف غير محوَّل |
| lib/oauthNativeCore.ts | 64 | أُلغي تسجيل الدخول عبر Google. يمكنك المحاولة مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| lib/oauthNativeCore.ts | 66 | تعذر المتابعة باستخدام Google. حاول مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| lib/oauthNativeCore.ts | 70 | عملية دخول Google قيد التنفيذ. | common | literal عربي | الملف غير محوَّل |
| lib/oauthNativeCore.ts | 71 | تعذر بدء تسجيل الدخول عبر Google. حاول مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| lib/oauthNativeCore.ts | 72 | تعذر بدء تسجيل الدخول عبر Google. حاول مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| lib/oauthNativeCore.ts | 73 | تعذر فتح نافذة Google. حاول مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| lib/oauthNativeCore.ts | 74 | انتهت صلاحية طلب الدخول. حاول مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| lib/oauthNativeCore.ts | 75 | لم تُنشأ الجلسة بعد الدخول. حاول مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| lib/oauthNativeCore.ts | 76 | لم تُمنح صلاحية الدخول إلى Google. | common | literal عربي | الملف غير محوَّل |
| lib/oauthNativeCore.ts | 77 | لم يصل رمز الدخول من Google. حاول مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| lib/oauthNativeCore.ts | 78 | رابط العودة من Google غير صالح. | common | literal عربي | الملف غير محوَّل |
| lib/oauthRedirect.ts | 27 | تعذر تحديد عنوان الموقع لإكمال تسجيل الدخول. افتح الموقع من رابطه المنشور. | common | literal عربي | الملف غير محوَّل |
| lib/oauthRedirect.ts | 28 | تسجيل الدخول عبر Google يتطلب اتصالاً آمناً (HTTPS). | common | literal عربي | الملف غير محوَّل |
| lib/oauthRedirect.ts | 30 | عنوان هذا الموقع غير مسموح لتسجيل الدخول عبر Google. أضفه إلى Redirect URLs في إعدادات المصادقة. | common | literal عربي | الملف غير محوَّل |
| lib/oauthRedirect.ts | 32 | لا يمكن تسجيل الدخول عبر Google من عنوان محلي في نسخة الإنتاج. افتح الموقع المنشور. | common | literal عربي | الملف غير محوَّل |
| lib/oauthRedirect.ts | 141 | أُلغي تسجيل الدخول عبر Google. يمكنك المحاولة مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| lib/oauthRedirect.ts | 142 | تعذر إكمال تسجيل الدخول عبر Google. حاول مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| lib/oauthRedirect.ts | 143 | خدمة Google غير متاحة الآن. حاول بعد قليل. | common | literal عربي | الملف غير محوَّل |
| lib/oauthRedirect.ts | 144 | طلب الدخول غير صالح. ابدأ تسجيل الدخول من جديد. | common | literal عربي | الملف غير محوَّل |
| lib/oauthRedirect.ts | 145 | تسجيل الدخول عبر Google غير مسموح لهذا العنوان. راجع Redirect URLs في إعدادات المصادقة. | common | literal عربي | الملف غير محوَّل |
| lib/oauthRedirect.ts | 151 | تعذر إكمال تسجيل الدخول عبر Google. حاول مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| lib/onboardingPassword.ts | 25 | اختر كلمة مرور من ${…} أحرف على الأقل. | common | ديناميكي (template) | الملف غير محوَّل |
| lib/onboardingPassword.ts | 25 | } أحرف على الأقل.` | common | literal عربي | الملف غير محوَّل |
| lib/onboardingPassword.ts | 26 | تعذر تأكيد جلستك الحالية. لم تتغير كلمة المرور ولم تُحفظ بياناتك. أعد المحاولة. | common | literal عربي | الملف غير محوَّل |
| lib/onboardingPassword.ts | 27 | تعذر تعيين كلمة المرور. أعد المحاولة. | common | literal عربي | الملف غير محوَّل |
| lib/phoneLoginSession.ts | 19 | أكمل تحقق الأمان (CAPTCHA) ثم أعد المحاولة. | common | literal عربي | الملف غير محوَّل |
| lib/phoneLoginSession.ts | 20 | تعذر التحقق من الجلسة بعد الدخول. أعد المحاولة. | common | literal عربي | الملف غير محوَّل |
| lib/postControls.ts | 37 | تم الحفظ على هذا الجهاز فقط. طبّق ملف الترحيل supabase/migrations/20261028000000_post_controls.sql لتفعيل الحفظ في قاعدة البيانات. | common | literal عربي | الملف غير محوَّل |
| lib/postControls.ts | 418 | مقطع صوتي | common | literal عربي | الملف غير محوَّل |
| lib/postControls.ts | 460 | مقطع صوتي | common | literal عربي | الملف غير محوَّل |
| lib/postControls.ts | 470 | سنُظهر لك منشورات أقل مثل هذا | common | toast/alert | الملف غير محوَّل |
| lib/postControls.ts | 471 | سنُظهر لك المزيد مثل هذا | common | toast/alert | الملف غير محوَّل |
| lib/postControls.ts | 472 | تم إلغاء التفضيل | common | toast/alert | الملف غير محوَّل |
| lib/postControls.ts | 474 | تعذر حفظ التفضيل، حاول مرة أخرى | common | toast/alert | الملف غير محوَّل |
| lib/postControls.ts | 485 | تم إغلاق التعليقات | common | literal عربي | الملف غير محوَّل |
| lib/postControls.ts | 485 | تم فتح التعليقات | common | literal عربي | الملف غير محوَّل |
| lib/postControls.ts | 487 | تعذر تغيير حالة التعليقات | common | toast/alert | الملف غير محوَّل |
| lib/postControls.ts | 496 | تم تحديث المقطع الصوتي | common | literal عربي | الملف غير محوَّل |
| lib/postControls.ts | 496 | تم حذف المقطع الصوتي | common | literal عربي | الملف غير محوَّل |
| lib/postControls.ts | 498 | تعذر تحديث المقطع الصوتي | common | toast/alert | الملف غير محوَّل |
| lib/profileCompletion.ts | 40 | أدخل اسمك الكامل. | common | literal عربي | الملف غير محوَّل |
| lib/profileCompletion.ts | 41 | الاسم الكامل لا يزيد عن 120 محرفاً. | common | literal عربي | الملف غير محوَّل |
| lib/profileCompletion.ts | 42 | أدخل تاريخ ميلادك. | common | literal عربي | الملف غير محوَّل |
| lib/profileCompletion.ts | 43 | أدخل تاريخ ميلاد صالحاً بصيغة سنة-شهر-يوم. | common | literal عربي | الملف غير محوَّل |
| lib/profileCompletion.ts | 44 | تاريخ الميلاد يجب أن يكون بين 1900 واليوم. | common | literal عربي | الملف غير محوَّل |
| lib/profileCompletion.ts | 45 | اختر الجنس: ذكر أو أنثى. | common | literal عربي | الملف غير محوَّل |
| lib/profileCompletion.ts | 46 | يجب الموافقة على الشروط والأحكام وسياسة الخصوصية للمتابعة. | common | literal عربي | الملف غير محوَّل |
| lib/profileCompletion.ts | 47 | تعذر حفظ بياناتك. أعد المحاولة. | common | literal عربي | الملف غير محوَّل |
| lib/profileCompletion.ts | 48 | بنية إكمال التسجيل لم تُطبَّق على قاعدة البيانات بعد. | common | literal عربي | الملف غير محوَّل |
| lib/profileCompletion.ts | 49 | حُفظت بياناتك، لكن تعذر التحقق من اكتمال ملفك. أعد المحاولة. | common | literal عربي | الملف غير محوَّل |
| lib/profileFields.ts | 108 | لا جلسة صالحة لقراءة حقول الملف. | common | literal عربي | الملف غير محوَّل |
| lib/profileFields.ts | 117 | تعذر قراءة حقول الملف. | common | literal عربي | الملف غير محوَّل |
| lib/profileFields.ts | 122 | لم تُرجِع الدالة صفاً واحداً للملف. | common | literal عربي | الملف غير محوَّل |
| lib/profileFields.ts | 128 | لم تُرجِع الدالة بيانات الملف. | common | literal عربي | الملف غير محوَّل |
| lib/profileFields.ts | 138 | استجابة ناقصة: الحقل ${…} غير موجود. | common | ديناميكي (template) | الملف غير محوَّل |
| lib/profileFields.ts | 138 | } غير موجود.` | common | literal عربي | الملف غير محوَّل |
| lib/profileFields.ts | 141 | نوع غير صالح للحقل ${…}. | common | ديناميكي (template) | الملف غير محوَّل |
| lib/profileFields.ts | 146 | استجابة ناقصة: الحقل founder_number غير موجود. | common | literal عربي | الملف غير محوَّل |
| lib/profileFields.ts | 151 | قيمة غير صالحة للحقل founder_number. | common | literal عربي | الملف غير محوَّل |
| lib/profileFields.ts | 157 | فشل طلب حقول الملف. | common | literal عربي | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 29 | بدء النشر | common | literal عربي | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 30 | التحقق من جلسة الحساب | common | literal عربي | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 31 | إيقاظ الخادم وفحص الجاهزية | common | literal عربي | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 32 | ضغط وتجهيز الملف | common | literal عربي | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 33 | جلب توقيع الرفع من الخادم | common | literal عربي | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 34 | الرفع الفعلي إلى ImageKit | common | literal عربي | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 35 | إنشاء سجل media_assets | common | literal عربي | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 36 | استخراج الصوت وربط سجل الأصوات | common | literal عربي | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 37 | حفظ المنشور في Supabase (posts.upsert) | common | literal عربي | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 38 | معالجة الفيديو بعد الحفظ | common | literal عربي | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 39 | التحقق من الصف المحفوظ | common | literal عربي | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 83 | الرفع الفعلي إلى ImageKit | common | literal عربي | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 87 | جلب توقيع الرفع من الخادم | common | literal عربي | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 91 | ضغط وتجهيز الملف | common | literal عربي | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 92 | استخراج الصوت وربط سجل الأصوات | common | literal عربي | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 96 | حفظ المنشور في Supabase (posts.upsert) | common | literal عربي | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 97 | إنشاء سجل media_assets | common | literal عربي | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 98 | التحقق من الصف المحفوظ | common | literal عربي | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 133 | فشل الرفع الفعلي إلى ImageKit (رفض أو انقطاع من ImageKit) | common | literal عربي | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 134 | فشل جلب توقيع الرفع من الخادم (/api/media/imagekit-auth) — قبل أي إرسال إلى ImageKit | common | literal عربي | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 135 | فشل ضغط/تجهيز الملف محلياً في المتصفح — قبل أي شبكة | common | literal عربي | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 136 | فشل كتابة/قراءة المنشور في Supabase (قاعدة البيانات) | common | literal عربي | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 137 | فشل قبل مرحلة الرفع أو الحفظ (جلسة/شبكة/إيقاظ خادم) | common | literal عربي | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 188 | انتهت مهلة النشر قبل اكتمال الرفع أو الحفظ. | common | literal عربي | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 188 | خطأ بلا رسالة | common | literal عربي | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 194 | غير مصنَّف | common | literal عربي | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 261 | تقرير فشل نشر المنشور — آني | common | literal عربي | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 262 | توقيع ImageKit مفعّل: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 262 | نعم (VITE_IMAGEKIT_SIGNED_URLS=true) | common | literal عربي | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 262 | لا | common | literal عربي | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 263 | عدد المحاولات الفاشلة المسجلة: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 266 | الوقت: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 267 | المرحلة: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 268 | التصنيف: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 273 | رسالة الواجهة: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 274 | ملاحظة: انتهت مهلة النشر (90 ثانية) ولم يصل رد. | common | literal عربي | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 276 | لا يوجد فشل نشر مسجل في هذه الجلسة. | common | literal عربي | الملف غير محوَّل |
| lib/publishDiagnostics.ts | 278 | المتصفح: ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/pushForeground.ts | 47 | آني | common | literal عربي | الملف غير محوَّل |
| lib/pushForeground.ts | 48 | نشاط جديد على حسابك | common | literal عربي | الملف غير محوَّل |
| lib/pushNative.ts | 153 | تعذر تسجيل الجهاز في نظام الإشعارات. | common | literal عربي | الملف غير محوَّل |
| lib/pushNotifications.ts | 57 | إشعارات هذا الجهاز مفعّلة. | common | literal عربي | الملف غير محوَّل |
| lib/pushNotifications.ts | 58 | اسمح بالإشعارات من نافذة المتصفح لإكمال التفعيل. | common | literal عربي | الملف غير محوَّل |
| lib/pushNotifications.ts | 59 | الإشعارات محظورة من إعدادات المتصفح. اسمح بها ثم حاول مجدداً. | common | literal عربي | الملف غير محوَّل |
| lib/pushNotifications.ts | 61 | على iPhone وiPad لا تصل إشعارات الويب قبل تثبيت التطبيق: افتح آني في Safari، اضغط زر المشاركة، اختر «إضافة إلى الشاشة الرئيسية»، ثم افتح آني من الشاشة الرئيسية  | common | literal عربي | الملف غير محوَّل |
| lib/pushNotifications.ts | 63 | التطبيق مفتوح من الشاشة الرئيسية — يمكنك الآن تفعيل الإشعارات على هذا الجهاز. | common | literal عربي | الملف غير محوَّل |
| lib/pushNotifications.ts | 64 | هذا المتصفح لا يدعم إشعارات الويب على هذا الجهاز. | common | literal عربي | الملف غير محوَّل |
| lib/pushNotifications.ts | 65 | تتطلب الإشعارات فتح التطبيق عبر HTTPS. | common | literal عربي | الملف غير محوَّل |
| lib/pushNotifications.ts | 66 | تعذر حفظ رمز الإشعارات. تأكد من تطبيق ترحيل قاعدة البيانات ثم حاول مجدداً. | common | literal عربي | الملف غير محوَّل |
| lib/pushNotifications.ts | 67 | لم يتأكد حفظ رمز الإشعارات على الخادم. أعد المحاولة. | common | literal عربي | الملف غير محوَّل |
| lib/pushNotifications.ts | 347 | سجّل الدخول أولاً لتفعيل الإشعارات. | common | literal عربي | الملف غير محوَّل |
| lib/pushNotifications.ts | 348 | قاعدة البيانات غير مهيأة. | common | literal عربي | الملف غير محوَّل |
| lib/pushNotifications.ts | 351 | تعذر التحقق من الحساب النشط. أعد تسجيل الدخول ثم حاول مجدداً. | common | literal عربي | الملف غير محوَّل |
| lib/pushNotifications.ts | 352 | الحساب النشط لا يطابق هذا الجهاز. أعد تسجيل الدخول. | common | literal عربي | الملف غير محوَّل |
| lib/pushNotifications.ts | 386 | خدمة Firebase Messaging غير مدعومة في هذا المتصفح. | common | literal عربي | الملف غير محوَّل |
| lib/pushNotifications.ts | 398 | لم يُصدر Firebase رمزاً لهذا الجهاز. | common | literal عربي | الملف غير محوَّل |
| lib/pushNotifications.ts | 410 | تعذر تفعيل الإشعارات الآن. تحقق من إعداد Firebase والاتصال ثم حاول مجدداً. | common | literal عربي | الملف غير محوَّل |
| lib/pushNotifications.ts | 478 | سجّل الدخول أولاً لتفعيل الإشعارات. | common | literal عربي | الملف غير محوَّل |
| lib/pushNotifications.ts | 479 | قاعدة البيانات غير مهيأة. | common | literal عربي | الملف غير محوَّل |
| lib/pushNotifications.ts | 481 | تعذر التحقق من الحساب النشط. أعد تسجيل الدخول ثم حاول مجدداً. | common | literal عربي | الملف غير محوَّل |
| lib/pushNotifications.ts | 482 | الحساب النشط لا يطابق هذا الجهاز. أعد تسجيل الدخول. | common | literal عربي | الملف غير محوَّل |
| lib/pushNotifications.ts | 484 | المسار الأصلي غير متاح على هذا الجهاز. | common | literal عربي | الملف غير محوَّل |
| lib/pushNotifications.ts | 498 | تعذر التحقق من الحساب النشط بعد التسجيل. أعد المحاولة. | common | literal عربي | الملف غير محوَّل |
| lib/pushNotifications.ts | 499 | تغيّر الحساب النشط أثناء التسجيل. أعد المحاولة. | common | literal عربي | الملف غير محوَّل |
| lib/pushNotifications.ts | 513 | سجّل الدخول أولاً لتفعيل إشعارات المكالمات. | common | literal عربي | الملف غير محوَّل |
| lib/pushNotifications.ts | 514 | قاعدة البيانات غير مهيأة. | common | literal عربي | الملف غير محوَّل |
| lib/pushNotifications.ts | 516 | لم يصل رمز VoIP صالح من النظام. | common | literal عربي | الملف غير محوَّل |
| lib/pushNotifications.ts | 519 | الحساب النشط لا يطابق هذا الجهاز. أعد تسجيل الدخول. | common | literal عربي | الملف غير محوَّل |
| lib/pushNotifications.ts | 538 | لا حساب نشط. | common | literal عربي | الملف غير محوَّل |
| lib/pushNotifications.ts | 539 | قاعدة البيانات غير مهيأة. | common | literal عربي | الملف غير محوَّل |
| lib/pushNotifications.ts | 543 | تعذر التحقق من الحساب النشط قبل إلغاء تسجيل الجهاز. | common | literal عربي | الملف غير محوَّل |
| lib/pushNotifications.ts | 547 | لا جهاز مسجّل محلياً. | common | literal عربي | الملف غير محوَّل |
| lib/pushNotifications.ts | 553 | تعذر إلغاء تسجيل هذا الجهاز الآن. | common | literal عربي | الملف غير محوَّل |
| lib/pushNotifications.ts | 555 | تم إلغاء تسجيل هذا الجهاز. | common | literal عربي | الملف غير محوَّل |
| lib/pushNotifications.ts | 558 | تعذر إلغاء تسجيل هذا الجهاز الآن. | common | literal عربي | الملف غير محوَّل |
| lib/pushSignOut.ts | 26 | تعذر إلغاء تسجيل هذا الجهاز من الإشعارات، فلم تُنهَ الجلسة. تحقق من الاتصال وأعد المحاولة. | common | literal عربي | الملف غير محوَّل |
| lib/pushSignOut.ts | 29 | أُلغي تسجيل هذا الجهاز، لكن تعذر إنهاء الجلسة. أعد المحاولة أو أعد تحميل الصفحة. | common | literal عربي | الملف غير محوَّل |
| lib/pushSignOut.ts | 32 | تعذر التحقق من الجلسة الحالية، فلم يُنهَ تسجيل هذا الجهاز ولم تُنهَ الجلسة. تحقق من الاتصال وأعد المحاولة. | common | literal عربي | الملف غير محوَّل |
| lib/pushSignOut.ts | 35 | تم إلغاء تسجيل هذا الجهاز من الإشعارات وتسجيل الخروج. | common | literal عربي | الملف غير محوَّل |
| lib/pushSignOut.ts | 38 | تم تسجيل الخروج. لم يكن هذا الجهاز مسجلاً للإشعارات. | common | literal عربي | الملف غير محوَّل |
| lib/reportSubmit.ts | 111 | سبق أن أبلغت عن هذا المنشور. | common | literal عربي | الملف غير محوَّل |
| lib/reportSubmit.ts | 113 | لم يتم تجهيز جدول البلاغات بعد في قاعدة البيانات. طبّق ملف الترحيل supabase/migrations لتفعيل الإبلاغ. | common | literal عربي | الملف غير محوَّل |
| lib/reportSubmit.ts | 115 | تعذر تسجيل البلاغ: صلاحيات الجدول تمنع الإرسال. راجع سياسات RLS في supabase/migrations. | common | literal عربي | الملف غير محوَّل |
| lib/reportSubmit.ts | 117 | تعذر إرسال البلاغ، حاول مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| lib/roseBadge.ts | 244 | عميل Supabase غير متاح؛ لم يُحفظ موضع الوردة. | common | literal عربي | الملف غير محوَّل |
| lib/roseBadge.ts | 247 | لا جلسة؛ لم يُحفظ موضع الوردة. | common | literal عربي | الملف غير محوَّل |
| lib/roseBadge.ts | 252 | موضع أو حجم غير صالح؛ لم يُحفظ شيء. | common | literal عربي | الملف غير محوَّل |
| lib/roseBadge.ts | 270 | أعمدة وسام الوردة غير موجودة على القاعدة بعد؛ لم يُحفظ شيء. | common | literal عربي | الملف غير محوَّل |
| lib/roseBadge.ts | 272 | تعذّر حفظ موضع الوردة. | common | literal عربي | الملف غير محوَّل |
| lib/roseBadge.ts | 277 | لم يؤكد الخادم حفظ موضع الوردة؛ أُعيدت القيم السابقة. | common | literal عربي | الملف غير محوَّل |
| lib/roseBadge.ts | 283 | فشل طلب حفظ موضع الوردة. | common | literal عربي | الملف غير محوَّل |
| lib/sounds.ts | 81 | الصوت الأصلي - ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/sounds.ts | 81 | المستخدم | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 33 | أصلي | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 36 | أبيض وأسود | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 37 | رمادي | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 38 | أحادي داكن | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 39 | فضي | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 40 | سيبيا | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 43 | زاهي | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 44 | هادئ | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 45 | باهت | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 48 | دافئ | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 55 | بارد | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 62 | فينتج | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 67 | باستيل | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 68 | استوائي | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 69 | نعناعي | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 72 | سطوع عالٍ | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 73 | إضاءة ناعمة | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 74 | تعتيم سينمائي | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 75 | توازن الإضاءة | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 76 | غروب | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 77 | إضاءة الظلال | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 80 | سينمائي | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 81 | تل أورنج | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 82 | بلوكباستر | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 83 | نوار | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 84 | فيلم قديم | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 85 | نيون | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 88 | بورتريه | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 89 | نعومة الألوان | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 90 | تباين محسّن | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 91 | طبيعي | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 92 | توهج | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 95 | عتيق | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 96 | درجات البني | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 97 | أفلام باهتة | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 98 | حراري | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 99 | أخضر ساطع | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 100 | دوتون | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 103 | حالم | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 104 | بولارويد | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 105 | ساعة ذهبية | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 106 | أرجواني نيلي | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 107 | ليل بارد | common | literal عربي | الملف غير محوَّل |
| lib/storyFilters.ts | 108 | كاندي | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 23 | القاهرة | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 24 | تجوال | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 25 | المراعي | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 26 | أميري | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 27 | رقعة | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 28 | رقعة حبر | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 29 | ريم كوفي | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 30 | كوفي | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 31 | نسخ | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 32 | نسخ حديث | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 33 | شهرزاد | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 34 | لطيف | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 35 | المسيري | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 36 | تشانغا | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 37 | مدى | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 38 | مركزي | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 39 | هرمتان | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 40 | بالو | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 41 | IBM بلكس | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 42 | الإسكندرية | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 43 | كوفام | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 44 | مرحي (حركي) | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 45 | ريدكس | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 46 | روبيك | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 47 | رقاص (عريض) | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 48 | لاله زار | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 49 | كاتبة | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 50 | جمهورية | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 51 | قاهري | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 52 | كلزار (نستعليق) | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 53 | فايبس | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 56 | آيفون (SF) | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 60 | آيفون عربي | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 127 | بدون خلفية | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 128 | أسود | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 129 | أبيض | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 130 | أحمر | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 131 | أزرق | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 132 | أخضر | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 133 | أصفر | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 134 | بنفسجي | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 135 | وردي | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 136 | تدرّج | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 140 | عادي | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 141 | آلة كاتبة | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 142 | انبثاق | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 143 | من الأسفل | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 144 | من الأعلى | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 145 | من اليمين | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 146 | من اليسار | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 147 | قفز | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 148 | توهج | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 159 | محاذاة لليمين | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 160 | محاذاة للمنتصف | common | literal عربي | الملف غير محوَّل |
| lib/storyFonts.ts | 161 | محاذاة لليسار | common | literal عربي | الملف غير محوَّل |
| lib/storyUpload.ts | 63 | أُلغيت العملية. | common | literal عربي | الملف غير محوَّل |
| lib/storyUpload.ts | 69 | أُلغيت العملية. | common | literal عربي | الملف غير محوَّل |
| lib/storyUpload.ts | 117 | مسارات /api لا تصل إلى خدمة الـAPI على هذا المضيف: | common | literal عربي | الملف غير محوَّل |
| lib/storyUpload.ts | 118 | /api/media/imagekit-auth أعاد صفحة بدل JSON. | common | literal عربي | الملف غير محوَّل |
| lib/storyUpload.ts | 119 | أضف API_PROXY_TARGET في إعدادات بناء النشر (Netlify) بعنوان خدمة الـAPI، | common | literal عربي | الملف غير محوَّل |
| lib/storyUpload.ts | 120 | أو افتح التطبيق من مضيف الـAPI نفسه. | common | literal عربي | الملف غير محوَّل |
| lib/storyUpload.ts | 126 | تعذر تجهيز توقيع رفع الوسائط (HTTP ${…}) — الخادم ما يزال يُقلَع أو غير متاح${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/storyUpload.ts | 126 | }) — الخادم ما يزال يُقلَع أو غير متاح${ | common | literal عربي | الملف غير محوَّل |
| lib/storyUpload.ts | 128 | تعذر تجهيز توقيع رفع الوسائط. | common | literal عربي | الملف غير محوَّل |
| lib/storyUpload.ts | 176 | أُلغيت العملية. | common | literal عربي | الملف غير محوَّل |
| lib/storyUpload.ts | 336 | فشل رفع الوسائط (HTTP ${…})${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/storyUpload.ts | 345 | أُلغيت عملية رفع الوسائط. | common | literal عربي | الملف غير محوَّل |
| lib/storyUpload.ts | 385 | فشل الرفع عبر الخادم (${…}) | common | ديناميكي (template) | الملف غير محوَّل |
| lib/storyUpload.ts | 422 | فشل رفع الوسائط | common | literal عربي | الملف غير محوَّل |
| lib/storyUpload.ts | 424 | تعذر رفع ملف الوسائط. حاول مرة أخرى. | common | literal عربي | الملف غير محوَّل |
| lib/textLayout.ts | 111 | } — الاسم كاملاً؛ اسحب أفقياً لعرضه كله` | common | literal عربي | الملف غير محوَّل |
| lib/types.ts | 97 | إشارات | common | literal عربي | الملف غير محوَّل |
| lib/types.ts | 289 | عضو جديد | common | literal عربي | الملف غير محوَّل |
| lib/types.ts | 290 | عضو آني | common | literal عربي | الملف غير محوَّل |
| lib/types.ts | 291 | مستخدم | common | literal عربي | الملف غير محوَّل |
| lib/types.ts | 292 | مستخدم جديد | common | literal عربي | الملف غير محوَّل |
| lib/types.ts | 293 | مستخدم آني | common | literal عربي | الملف غير محوَّل |
| lib/types.ts | 329 | } ألف` | common | literal عربي | الملف غير محوَّل |
| lib/types.ts | 332 | } مليون` | common | literal عربي | الملف غير محوَّل |
| lib/uploadLedgerQueue.ts | 121 | [upload-ledger] فشلت عملية ${…} في ${…} — الانتقال إلى التخزين البديل: | common | ديناميكي (template) | الملف غير محوَّل |
| lib/uploadLedgerQueue.ts | 121 | } في ${ | common | literal عربي | الملف غير محوَّل |
| lib/uploadLedgerQueue.ts | 121 | } — الانتقال إلى التخزين البديل:` | common | literal عربي | الملف غير محوَّل |
| lib/userSuggestions.ts | 56 | تعذر تحميل الاقتراحات. | common | literal عربي | الملف غير محوَّل |
| lib/userSuggestionsCore.ts | 33 | لديكم أصدقاء مشتركون | common | literal عربي | الملف غير محوَّل |
| lib/userSuggestionsCore.ts | 34 | يتابعه شخص من دائرتك | common | literal عربي | الملف غير محوَّل |
| lib/userSuggestionsCore.ts | 35 | حساب مقترح لك | common | literal عربي | الملف غير محوَّل |
| lib/usernameRules.ts | 38 | من محرف واحد إلى 32 محرفاً: حروف إنجليزية (a-z) أو أرقام (0-9) أو نقطة أو شرطة سفلية، بلا مسافات. | common | literal عربي | الملف غير محوَّل |
| lib/usernameRules.ts | 41 | اسم المستخدم هذا مستخدم بالفعل | common | literal عربي | الملف غير محوَّل |
| lib/usernameRules.ts | 44 | أدخل اسم مستخدم. | common | literal عربي | الملف غير محوَّل |
| lib/usernameRules.ts | 45 | اسم المستخدم لا يزيد عن ${…} محرفاً. | common | ديناميكي (template) | الملف غير محوَّل |
| lib/usernameRules.ts | 45 | } محرفاً.` | common | literal عربي | الملف غير محوَّل |
| lib/usernameRules.ts | 47 | اسم المستخدم يقبل الحروف الإنجليزية والأرقام والنقطة والشرطة السفلية فقط، بلا مسافات أو محارف أخرى. | common | literal عربي | الملف غير محوَّل |
| lib/usernameRules.ts | 48 | اسم المستخدم مستخدم بالفعل. اختر اسماً آخر. | common | literal عربي | الملف غير محوَّل |
| lib/usernameRules.ts | 53 | اسم المستخدم متاح. | common | literal عربي | الملف غير محوَّل |
| lib/usernameRules.ts | 54 | هذا اسم المستخدم الحالي لحسابك. | common | literal عربي | الملف غير محوَّل |
| lib/usernameRules.ts | 55 | تعذر التحقق من توفر اسم المستخدم الآن. أعد المحاولة. | common | literal عربي | الملف غير محوَّل |
| lib/walletBalanceStore.ts | 81 | مجاني ${…} · قديم ${…} · مدفوع ${…} | common | ديناميكي (template) | الملف غير محوَّل |
| lib/walletBalanceStore.ts | 81 | } · قديم ${ | common | literal عربي | الملف غير محوَّل |
| lib/walletBalanceStore.ts | 81 | } · مدفوع ${ | common | literal عربي | الملف غير محوَّل |
| modules/admin-broadcast/AdminBroadcastBubble.tsx | 24 | إغلاق الإشعار | common | سمة JSX | الملف غير محوَّل |
| modules/admin-broadcast/AdminBroadcastSection.tsx | 64 | تعذر إرسال الإشعار. | common | literal عربي | الملف غير محوَّل |
| modules/admin-broadcast/AdminBroadcastSection.tsx | 68 | تعذر تأكيد نجاح الإرسال من الخادم. | common | literal عربي | الملف غير محوَّل |
| modules/admin-broadcast/AdminBroadcastSection.tsx | 76 | تم إرسال الإشعار إلى ${…} حساب. | common | ديناميكي (template) | الملف غير محوَّل |
| modules/admin-broadcast/AdminBroadcastSection.tsx | 76 | } حساب.` | common | literal عربي | الملف غير محوَّل |
| modules/admin-broadcast/AdminBroadcastSection.tsx | 81 | تعذر إرسال الإشعار. | common | literal عربي | الملف غير محوَّل |
| modules/admin-broadcast/AdminBroadcastSection.tsx | 89 | إرسال إشعار لجميع المستخدمين | common | JSX | الملف غير محوَّل |
| modules/admin-broadcast/AdminBroadcastSection.tsx | 91 | يظهر النص كفقاعة بيضاء أسفل شريط القصص في الرئيسية، ويُسجَّل في إشعارات كل حساب، ويُرسل إلى أجهزة المستخدمين المسجلة عبر قائمة الإرسال الحالية. | common | JSX | الملف غير محوَّل |
| modules/admin-broadcast/AdminBroadcastSection.tsx | 96 | نص الإشعار | common | JSX | الملف غير محوَّل |
| modules/admin-broadcast/AdminBroadcastSection.tsx | 101 | اكتب رسالة الإشعار لجميع المستخدمين… | common | سمة JSX | الملف غير محوَّل |
| modules/admin-broadcast/AdminBroadcastSection.tsx | 102 | نص الإشعار | common | سمة JSX | الملف غير محوَّل |
| modules/admin-broadcast/AdminBroadcastSection.tsx | 112 | حرف | common | JSX | الملف غير محوَّل |
| modules/admin-broadcast/AdminBroadcastSection.tsx | 114 | بايت | common | JSX | الملف غير محوَّل |
| modules/admin-broadcast/AdminBroadcastSection.tsx | 124 | معاينة | common | JSX | الملف غير محوَّل |
| modules/admin-broadcast/AdminBroadcastSection.tsx | 132 | جارٍ الإرسال… | common | literal عربي | الملف غير محوَّل |
| modules/admin-broadcast/AdminBroadcastSection.tsx | 132 | إرسال للجميع | common | literal عربي | الملف غير محوَّل |
| modules/admin-broadcast/AdminBroadcastSection.tsx | 140 | إلغاء | common | JSX | الملف غير محوَّل |
| modules/admin-broadcast/AdminBroadcastSection.tsx | 148 | معاينة الإشعار | common | سمة JSX | الملف غير محوَّل |
| modules/admin-broadcast/adminBroadcast.ts | 9 | اني \| Ani | common | literal عربي | الملف غير محوَّل |
| modules/admin-broadcast/adminBroadcast.ts | 14 | النص يتجاوز الحد الآمن (${…} حرف و${…} بايت). | common | ديناميكي (template) | الملف غير محوَّل |
| modules/admin-broadcast/adminBroadcast.ts | 14 | } حرف و${ | common | literal عربي | الملف غير محوَّل |
| modules/admin-broadcast/adminBroadcast.ts | 14 | } بايت).` | common | literal عربي | الملف غير محوَّل |
| modules/admin-broadcast/adminBroadcast.ts | 56 | اكتب نص الإشعار أولاً. | common | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 116 | — سُجّل الضغط | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 143 | نُسخ التقرير بلا أسرار. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 145 | تعذر النسخ: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 160 | فحص نظام الإشعارات | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 162 | أداة تشخيص مستقلة: تقرأ وتقيس، ولا تغيّر أي إعداد إنتاجي ولا ترسل إشعارات من تلقاء نفسها. | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 165 | الصلاحية: | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 170 | جارٍ الفحص… | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 170 | بدء الفحص الشامل | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 173 | إعادة الفحص | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 176 | جارٍ الاختبار… | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 176 | اختبار إشعار | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 179 | جارٍ اختبار Push… | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 179 | اختبار Push والجهاز في الخلفية | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 185 | خطأ في الأداة | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 192 | دليل فتح الإشعار: | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 198 | لم يجرَ فحص بعد | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 200 | ابدأ بالفحص الشامل. لن يُعلن أي نجاح بلا دليل، ولن يُدَّعى وصول Push أثناء إغلاق التطبيق بلا حدث يسجّله عامل الخدمة. | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 210 | النتيجة: | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 214 | الوقت: | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 215 | الجهاز: | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 216 | وضع العرض: | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 216 | · HTTPS: | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 216 | نعم | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 216 | لا | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 216 | · الإذن: | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 217 | معرّف الاختبار: | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 218 | آخر مرحلة ناجحة: | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 219 | أول مرحلة غير مكتملة: | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 220 | الأسرار المحذوفة: | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 220 | · التخزين: | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 220 | محلي | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 220 | غير محفوظ | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 223 | نسخ التقرير | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 232 | مسح السجل المحلي | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 239 | الفحص المحلي | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 245 | رحلة الإشعار | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 248 | الإرسال: | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 249 | الدليل المسجّل من الجهاز: | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 249 | حدثاً | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 250 | الانتظار: | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 250 | ثانية | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 251 | اختبار العرض المحلي: | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 259 | الأسباب والتوصيات | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 261 | لا سبب مثبت من الأدلة المتاحة. | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 278 | الإصلاح: | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 279 | الملف: | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 292 | ملاحظات الحدود | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 303 | آخر عمليات الفحص | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 304 | لا سجل محلي بعد. | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 321 | المسار: | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnostics.tsx | 321 | · الحالات: | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnosticsPage.tsx | 48 | جارٍ التحقق من صلاحية المسؤول… | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnosticsPage.tsx | 56 | غير مصرّح | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnosticsPage.tsx | 58 | فحص نظام الإشعارات متاح للمسؤول المعتمد فقط. الصلاحية تُتحقق في الخادم، ولا تُستنتج من الواجهة. | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/NotificationDiagnosticsPage.tsx | 61 | المسار: | notifications | JSX | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.adapters.ts | 118 | لم يُجرَّب: الإذن أو عامل الخدمة غير جاهز. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.adapters.ts | 134 | لا جلسة نشطة: تعذر فحص الأجهزة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.adapters.ts | 137 | لا جلسة نشطة: تعذر فحص المهام. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.adapters.ts | 137 | لا جلسة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.adapters.ts | 193 | دالة الاختبار الخادمية غير منشورة: لا يمكن إنشاء إشعار اختباري حقيقي من الواجهة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.adapters.ts | 194 | رفض الخادم طلب الاختبار: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.adapters.ts | 216 | أرسلت الدالة الاختيارية إشعاراً مباشراً إلى الجهاز المصرح به. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.adapters.ts | 217 | أنشأ الخادم مهمة إشعار اختبارية، والعامل لا يمرّر معرّف التشخيص. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.adapters.ts | 218 | لم تُؤكد الدالة إرسال الإشعار. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.adapters.ts | 230 | دالة الاختبار الخادمية غير منشورة: لا يمكن إنشاء مهمة إشعار حقيقية من الواجهة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.adapters.ts | 231 | تعذر طلب الاختبار: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 28 | لا جلسة نشطة | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 29 | الفحص جرى قبل تسجيل الدخول، فمعظم مراحل الأجهزة والمهام غير قابلة للقياس. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 34 | مرحلة الاتصال بالجلسة: FAILED | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 35 | سجّل الدخول بحساب مسؤول معتمد ثم أعد الفحص. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 44 | إذن الإشعارات مرفوض | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 45 | المتصفح يرفض عرض الإشعارات لهذا الموقع، فلا يمكن أن يظهر أي إشعار. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 51 | من إعدادات المتصفح: اسمح بالإشعارات لهذا الموقع ثم أعد الفحص. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 57 | الإذن لم يُطلب بعد | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 58 | لا يوجد إشعار مسموح قبل منح الإذن؛ التسجيل قد ينجح بلا صلاحية عرض. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 64 | فعّل الإشعارات من واجهة التطبيق (على iOS بعد التثبيت فقط). | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 72 | المتصفح لا يدعم إشعارات الويب | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 73 | لا Notification أو لا Service Worker: لا مسار لاستقبال Push أو عرضه. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 79 | مدعوم | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 79 | غير مدعوم | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 80 | مدعوم | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 80 | غير مدعوم | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 82 | استخدم متصفحاً حديثاً (Chrome/Edge/Safari 16.4+)، أو ثبّت التطبيق على iPhone. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 90 | التطبيق غير مثبت على iPhone/iPad | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 91 | Web Push على iOS لا يعمل قبل «إضافة إلى الشاشة الرئيسية» والفتح من الأيقونة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 97 | Safari ← مشاركة ← إضافة إلى الشاشة الرئيسية، ثم افتح آني من الأيقونة وأعد الفحص. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 105 | عامل الخدمة غير مسجّل | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 106 | بلا عامل خدمة مسجّل على /firebase-messaging-sw.js لا يوجد من يستقبل Push في الخلفية. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 111 | التسجيلات = ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 112 | أعد تفعيل الإشعارات من واجهة التطبيق؛ إن استمر الفشل فافحص مسار التسجيل ونطاقه. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 120 | عامل الخدمة المنشور لا يحمل جسر التشخيص | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 121 | التسجيل قائم لكن العامل لم يردّ على رسالة التشخيص، فالنسخة المنشورة أقدم من المستودع. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 127 | أعد نشر الواجهة (أو حدّث عامل الخدمة) ثم أعد الفحص. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 136 | ملف عامل الخدمة المنشور لا يطابق المتوقع | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 137 | ملف العامل المنشور لا يحمل الأيقونة أو منع التكرار المتوقع، فقد تظهر الإشعارات بمربع فارغ أو مكررة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 143 | تأكد أن النشر الأخير يحمل نسخة المستودع من public/firebase-messaging-sw.js. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 151 | إعدادات Firebase غير مضمّنة في البناء | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 152 | قيم إعداد تطبيق الويب ناقصة في الحزمة المنشورة، فلا يمكن تهيئة Messaging ولا إصدار رمز. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 158 | ناقص: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 159 | مشروع Firebase مرفوض (المشروع القديم) | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 160 | اضبط VITE_FIREBASE_* في بيئة البناء (Netlify/Render) ثم أعد النشر. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 168 | مفتاح VAPID غير مضبوط | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 169 | بدون مفتاح VAPID لا يصدر Firebase رمزاً، ولا يوجد اشتراك Push لهذا الجهاز. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 174 | VITE_FIREBASE_VAPID_KEY فارغ | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 175 | أضف مفتاح VAPID العام من Firebase Console إلى متغيرات البناء ثم أعد النشر. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 183 | تعذر إصدار رمز FCM | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 184 | طلب الرمز فشل، فلا يوجد عنوان لهذا الجهاز في Firebase. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 189 | بلا رسالة من Firebase | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 190 | راجع إعدادات Firebase وVAPID، وتأكد أن إشعارات Service Worker مسموحة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 199 | لا أجهزة نشطة للمستلم | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 199 | هذا التثبيت غير مسجّل | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 201 | لا صف نشط في device_tokens للحساب: العامل لن يجد جهازاً يرسل إليه، وقد تبقى المهمة بلا تسليم. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 202 | أجهزة الحساب مسجّلة، لكن معرّف هذا التثبيت غير موجود: إشعار هذا الجهاز لن يصل. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 208 | الأجهزة النشطة = ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 209 | معرّف التثبيت = ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 209 | غير محفوظ محلياً | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 211 | افتح واجهة الإشعارات في التطبيق واضغط التفعيل ليُسجَّل الجهاز (aani_register_device_token). | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 219 | تسجيل مكرر للتثبيت نفسه | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 220 | أكثر من صف نشط للمعرّف نفسه: قد يصل الإشعار مرتين على الجهاز نفسه. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 225 | عدد التكرار = ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 226 | راجع صفوف device_tokens لهذا الحساب وألغِ الزائد عبر aani_revoke_device_token. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 234 | مهام الإرسال غير مقروءة من الواجهة | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 235 | notification_outbox بلا أي سياسة RLS للمستخدم؛ قراءتها تحتاج دالة الأداة الخادمية غير المنشورة بعد. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 240 | الدالة غير موجودة | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 241 | طبّق ملف SQL الأداة (بعد المراجعة) لتصبح المهام والأجهزة والجدولة مقروءة للمسؤول. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 249 | مهام إشعار فاشلة في الـOutbox | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 250 | العامل سجّل فشلاً نهائياً لمهمة: السبب مكتوب في last_error للصف. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 257 | بلا رسالة | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 258 | اقرأ last_error للمهمة الفاشلة: قد يكون رمزاً غير صالح أو رفضاً من Firebase أو خطأ شبكة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 266 | مهام لم تُعالج بعد | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 267 | توجد مهام pending: العامل إما لا يعمل، أو لم يحن وقتها، أو توقفت الجدولة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 273 | تحقق من cron التشغيل ومن نشر push-outbox ثم شغّل العامل يدوياً مرة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 281 | الجدولة لا تعمل | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 282 | الجدولة معرّفة لكن لا تشغيل مسجّل لها، فالمهام تنتظر إلى ما لا نهاية. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 287 | لا تشغيل مسجّل | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 288 | أعد جدولة عامل الإرسال (pg_cron) أو استخدم مُشغّلاً خارجياً. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 296 | عامل الإرسال غير مثبت | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 297 | لا مهمة أنهِيت بنجاح مسجّلة، فلا دليل على أن العامل يعمل أو أن الجدولة تستدعيه. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 302 | المهام المقروءة = ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 303 | أنشئ إشعاراً حقيقياً أو استخدم اختبار Push، ثم راجع status المهمة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 311 | Firebase رفض الطلب | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 312 | استجابة Firebase فاشلة للمهمة: الإرسال توقف قبل أي احتمال وصول. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 318 | اقرأ رمز خطأ Firebase في المهمة: رمز غير صالح، مشروع خاطئ، أو حساب خدمة ناقص. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 326 | Firebase قبل الطلب، ثم لا دليل على وصول Push | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 327 | قبول Firebase يعني قبول الطلب فقط: لا يثبت وصول الحدث إلى عامل الخدمة ولا عرض الإشعار. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 333 | استجابة Firebase = success | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 334 | استقبال Push = ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 336 | افحص وصول الحدث: عامل خدمة قديم، اشتراك Push منتهٍ، أو رمز أُلغي. لا تعتبر INFO من Firebase نجاحاً. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 344 | وصل Push لكن العرض فشل | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 345 | الحدث وصل إلى عامل الخدمة، وفشل تنفيذ showNotification: لا إشعار مرئي. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 351 | افحص إذن الإشعارات داخل العامل وبيانات showNotification (أيقونة/وسم). | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 359 | فتح التطبيق بعد الضغط لم يُختبر | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 360 | العرض نجح، لكن فتح المسار بعد الضغط يحتاج ضغطاً فعلياً على الإشعار. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 365 | لم يُسجَّل حدث notification_clicked | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 366 | اضغط الإشعار نفسه ثم أعد الفحص: يُسجَّل notification_clicked وفتح المسار. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 374 | بانتظار دليل من الجهاز | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 375 | لا قناة لتأكيد لحظة وصول Push، ولن يُدَّعى الوصول بلا حدث مسجّل من عامل الخدمة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 380 | لم يُسجَّل حدث push_received خلال المهلة | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 381 | أعد الفحص بعد وصول إشعار حقيقي، أو استخدم اختبار Push مع دالة الاختبار المنشورة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 389 | مسار الاختبار الحقيقي غير منشور | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 390 | لا دالة اختبار خادمية منشورة، فلا يمكن إنشاء مهمة إشعار اختبارية مقيّدة من الواجهة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 395 | دالة الاختبار غير منشورة | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.causes.ts | 396 | أضف دالة الاختبار الخادمية (موجودة في مصدر الأداة) بعد مراجعة صلاحياتها، ثم حدّث الصفحة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 33 | الجلسة نشطة والاتصال بقاعدة البيانات متاح. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 34 | الحساب | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 36 | لا جلسة نشطة: أكثر مراحل الفحص تحتاج حساباً مسجّلاً. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 39 | إذن الإشعارات ممنوح لهذا المتصفح. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 41 | إذن الإشعارات مرفوض: لا يمكن عرض أي إشعار حتى يُسمح به. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 43 | لم يُطلب الإذن بعد، فلا يوجد إشعار مسموح. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 45 | هذا المتصفح لا يوفّر واجهة الإشعارات. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 49 | المتصفح لا يدعم واجهة أو عاملاً لازماً لإشعارات الويب. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 50 | مدعوم | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 50 | غير مدعوم | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 51 | مدعوم | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 51 | غير مدعوم | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 54 | لا توجد واجهة PushManager: مسار الاشتراك المباشر غير متاح. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 55 | غير مدعوم | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 58 | IndexedDB غير متاح: لا يمكن تسجيل وصول Push أثناء إغلاق التطبيق. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 60 | واجهات الإشعارات وعامل الخدمة وPush متاحة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 61 | لم يُحدد | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 61 | مدعوم | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 61 | غير مدعوم | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 67 | على iPhone/iPad لا يعمل Web Push قبل التثبيت على الشاشة الرئيسية والفتح من الأيقونة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 68 | الإصدار | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 69 | وضع العرض | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 72 | التطبيق مثبت ويعمل بوضع standalone على iOS. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 73 | وضع العرض | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 78 | التطبيق مثبت ويعمل بوضع standalone على Android. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 79 | التطبيق يعمل في المتصفح على Android: Push يعمل عادة، لكن التثبيت يضمن السلوك الأفضل. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 81 | التثبيت ليس شرطاً لإشعارات الويب على هذا النظام. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 85 | المتصفح لا يدعم عوامل الخدمة: لا استقبال Push. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 87 | لا تسجيل لعامل الخدمة على /firebase-messaging-sw.js. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 88 | التسجيلات | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 91 | عامل الخدمة مسجّل لكنه ليس في حالة active بعد. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 92 | الحالة | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 95 | عامل الخدمة مسجّل ونشط، لكنه لم يردّ على رسالة التشخيص (نسخة منشورة قديمة؟). | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 96 | النطاق | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 97 | الرد | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 100 | عامل الخدمة مسجّل ونشط ويستجيب للرسائل. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 101 | النطاق | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 106 | تعذر جلب ملف عامل الخدمة المنشور للنص. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 107 | الخطأ | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 110 | لم يُقرأ ملف عامل الخدمة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 114 | ملف العامل المنشور يحمل منع التكرار وحارس التكرار وجسر التشخيص. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 115 | الحجم | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 115 | } محرف` | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 117 | ملف العامل المنشور لا يحمل ما تتوقعه الأداة: نسخة قديمة أو ناقصة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 118 | ناقص | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 123 | إعدادات Firebase العامة ناقصة في البناء المنشور: لا يمكن إصدار رمز. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 124 | ناقص | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 124 | مشروع Firebase مرفوض | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 127 | إعدادات Firebase العامة مكتملة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 128 | المشروع | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 133 | مفتاح VAPID العام مضبوط. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 134 | مفتاح VAPID العام غير مضبوط: لا رمز FCM ولا Push. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 138 | لم تُهيّأ Messaging لأن الإذن أو عامل الخدمة غير جاهز. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 138 | لا تُهيّأ Messaging بإعدادات ناقصة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 142 | تم تحميل Firebase Messaging وتهيئته. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 143 | Firebase Messaging غير مدعوم في هذا المتصفح. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 147 | صدر رمز FCM لهذا الجهاز. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 148 | طول الرمز | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 151 | صدر رمز لكنه لا يطابق الشكل المتوقع. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 152 | الطول | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 156 | لم يُطلب رمز في هذا الفحص. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 161 | تعذر فحص الأجهزة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 163 | لا جهاز نشطاً مسجّلاً لهذا الحساب في device_tokens. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 164 | الصفوف | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 167 | توجد أجهزة نشطة، لكن هذا التثبيت بلا معرّف محلي فلا يمكن مطابقته. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 168 | الأنشطة | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 171 | أجهزة الحساب موجودة، لكن هذا التثبيت تحديداً غير مسجّل: لن يصل إشعاره. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 172 | التثبيت | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 173 | الأنشطة | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 176 | هذا التثبيت مسجّل ونشط في device_tokens. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 177 | التثبيت | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 178 | آخر نشاط | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 184 | لا تكرار لتسجيل التثبيت نفسه. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 184 | لا قراءة للأجهزة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 185 | يوجد تكرار في تسجيل التثبيت نفسه — قد يصل الإشعار أكثر من مرة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 186 | التكرار | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 190 | قراءة مهام الإرسال متاحة عبر دالة الأداة الخادمية. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 205 | لا مهام إشعار لهذا الحساب: لا شيء يُقاس. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 206 | توجد مهام فاشلة في الـOutbox: الإرسال توقف عند سبب مسجّل. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 207 | توجد مهام لم تُعالج بعد: العامل قد لا يعمل. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 208 | كل المهام عولجت بنجاح. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 210 | حالات المهام غير مقروءة من الواجهة قبل نشر دالة الأداة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 214 | لا دليل على العامل من الواجهة قبل نشر دالة الأداة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 216 | العامل أنهى مهاماً بنجاح (status = sent). | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 217 | آخر مهمة | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 220 | مهمة قيد المعالجة الآن: العامل يعمل لكن الإنهاء لم يُلاحظ. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 221 | المحاولات | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 224 | لا مهام أنهِيت بعد: لا يمكن الجزم بأن العامل يعمل. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 229 | الجدولة موجودة ولها تشغيل مسجّل. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 230 | آخر تشغيل | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 232 | الجدولة معرّفة لكن لا تشغيل مسجّل: لا عامل يعمل دورياً. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 233 | التفصيل | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.collector.ts | 242 | التثبيت | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 95 | الاتصال بـSupabase والجلسة | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 96 | إذن الإشعارات | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 97 | دعم المتصفح والواجهات | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 98 | تثبيت التطبيق (PWA) | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 99 | تسجيل عامل الخدمة | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 100 | سلامة ملف firebase-messaging-sw.js | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 101 | إعدادات Firebase العامة | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 102 | مفتاح VAPID العام | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 103 | تهيئة Firebase Messaging | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 104 | الحصول على رمز FCM | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 105 | حفظ الجهاز في device_tokens | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 106 | تكرار تسجيل الجهاز | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 107 | قراءة notification_outbox | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 108 | حالات مهام الإرسال | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 109 | عامل الإرسال (push-outbox) | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 110 | الجدولة (Cron) | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 111 | إنشاء حدث اختباري | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 112 | إنشاء مهمة إشعار | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 113 | حفظ المهمة في Outbox | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 114 | التقاط المهمة بواسطة العامل | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 115 | العثور على الجهاز المستهدف | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 116 | إرسال الطلب إلى Firebase | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 117 | استجابة Firebase | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 118 | استقبال Push في عامل الخدمة | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 119 | تنفيذ عرض الإشعار | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 120 | فتح التطبيق بعد الضغط | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 124 | ناجح | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 125 | فاشل | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 126 | تحذير | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 127 | لم يُختبر | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 128 | غير مدعوم | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 129 | بانتظار الجهاز | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 130 | غير مؤكد | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 134 | سليم | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 135 | فيه خلل | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 136 | غير محسوم | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 140 | مؤكد | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 141 | مرجح | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 142 | غير محسوم | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 146 | الواجهة/العميل | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 147 | إعدادات البناء | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 150 | الخادم/العامل | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 151 | الجهاز/النظام | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 152 | إجراء المستخدم | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 156 | إصلاح في الكود | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 157 | إعداد خارجي | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 158 | إجراء من المستخدم | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.config.ts | 159 | تدخل خارجي | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.engine.ts | 35 | غير معروف | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.engine.ts | 36 | غير معروف | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.engine.ts | 61 | لم يُفحص. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.engine.ts | 70 | لم يُفحص. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.engine.ts | 74 | لم يُفحص. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.engine.ts | 82 | لم يُفحص. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.engine.ts | 85 | لم يُفحص. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.engine.ts | 161 | قبول Firebase للطلب لا يثبت وصول الإشعار ولا ظهوره على الجهاز. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.engine.ts | 162 | التطبيق المغلق: الدليل الوحيد المقبول هو حدث يسجّله عامل الخدمة في IndexedDB. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.engine.ts | 163 | السجل المحلي والأحداث تُحذف تلقائياً بعد ${…} يوماً. | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.engine.ts | 163 | } يوماً.` | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.engine.ts | 194 | تعذر جمع بيانات الفحص: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.engine.ts | 225 | لم يُطلب إرسال. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.engine.ts | 247 | تعذر تنفيذ الرحلة: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.engine.ts | 255 | لم يُجرَّ اختبار عرض محلي. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.engine.ts | 279 | التخزين المركزي: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.engine.ts | 282 | التخزين المركزي: تعذر الحفظ (${…}). | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.firebase.ts | 79 | لم يُجرَّب الحصول على الرمز. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.firebase.ts | 101 | Firebase Messaging غير مدعوم في هذا المتصفح. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.firebase.ts | 105 | مفتاح VAPID العام غير مضبوط. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.firebase.ts | 109 | لا تسجيل لعامل الخدمة لطلب الرمز. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.firebase.ts | 132 | الرمز العائد لا يطابق الشكل المتوقع لرمز FCM. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.permissions.ts | 13 | ممنوح | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.permissions.ts | 14 | مرفوض | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.permissions.ts | 15 | لم يُطلب بعد | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.permissions.ts | 16 | غير مدعوم | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.permissions.ts | 55 | غير معروف | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.permissions.ts | 75 | غير معروف | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.permissions.ts | 132 | تعذر تحديد إصدار iOS من User-Agent. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.permissions.ts | 138 | إصدار ${…} لا يدعم Web Push (المطلوب 16.4 أو أحدث). | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.permissions.ts | 138 | } لا يدعم Web Push (المطلوب 16.4 أو أحدث).` | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.permissions.ts | 144 | إصدار ${…} يدعم Web Push. | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.permissions.ts | 144 | } يدعم Web Push.` | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.permissions.ts | 149 | التطبيق يعمل بوضع standalone بعد التثبيت. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.permissions.ts | 150 | التطبيق ليس مثبتاً على الشاشة الرئيسية: لا Push على iOS قبل التثبيت. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.permissions.ts | 156 | وضع standalone دليل قوي على الفتح من الأيقونة، لكنه لا يثبته قطعياً من داخل الصفحة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.permissions.ts | 157 | لا يمكن اختبار الفتح من أيقونة الشاشة الرئيسية قبل التثبيت. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.permissions.ts | 161 | إذن الإشعارات ممنوح. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.permissions.ts | 163 | إذن الإشعارات مرفوض من إعدادات النظام. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.permissions.ts | 165 | لم يُطلب الإذن بعد، ولا يُطلب قبل التثبيت. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.permissions.ts | 167 | واجهة الإشعارات غير متاحة في هذا المتصفح. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.permissions.ts | 171 | عامل الخدمة مسجّل ونشط. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.permissions.ts | 172 | لا عامل خدمة نشط: لا يمكن استقبال Push. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.permissions.ts | 175 | يوجد رمز FCM صالح لهذا الجهاز. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.permissions.ts | 176 | لم يُحصل على رمز FCM في هذا الفحص. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 45 | اختبار إشعارات آني | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 46 | إشعار تشخيصي بلا محتوى خاص. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 97 | تعذر طلب الاختبار: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 108 | لم يُجرَّ اختبار عرض محلي. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 119 | لم يُجرَّ اختبار عرض محلي. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 132 | لم يُنفَّذ الاختبار. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 137 | تعذر الاختبار المحلي: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 144 | اختبار محلي داخل عامل الخدمة: لا يمر عبر Firebase ولا يثبت وصول Push. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 165 | الوقت | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 166 | الوسم | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 167 | التفصيل | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 184 | أُنشئ حدث اختباري بمعرّف ${…}. | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 185 | المعرّف | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 191 | لم يُنشأ حدث اختباري في هذه الجولة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 201 | وُجد ${…} جهازاً نشطاً يمكن الإرسال إليه. | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 201 | } جهازاً نشطاً يمكن الإرسال إليه.` | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 202 | الأجهزة النشطة | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 208 | لا جهاز نشطاً مسجّلاً: العامل لا يجد جهازاً للإرسال. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 209 | الأجهزة النشطة | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 214 | لم تُطلب مهمة إشعار من الخادم في هذه الجولة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 219 | دالة الاختبار الخادمية غير منشورة: لا مسار لإنشاء مهمة إشعار اختبارية. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 224 | فشل إنشاء المهمة: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 227 | توقفت الرحلة قبل هذه المرحلة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 235 | اختبار مباشر إلى الجهاز المصرح به: لا يمر عبر notification_outbox. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 245 | أرسلت الدالة الاختيارية الطلب إلى Firebase لجهاز واحد مصرح به. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 247 | المرجع | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 248 | الجهاز مصرّح | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 248 | نعم | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 248 | غير مؤكد | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 255 | قبل Firebase الطلب (قبول الطلب لا يعني وصول الإشعار ولا ظهوره). | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 256 | الحالة | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 263 | رفض مسار الاختبار الإرسال: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 263 | بلا رسالة | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 270 | رفض Firebase الطلب: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 270 | بلا رسالة | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 271 | الحالة | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 278 | لا حالة إرسال مؤكدة من الدالة الاختيارية. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 285 | لا استجابة Firebase مسجّلة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 294 | أنشأ الخادم مهمة إشعار اختبارية. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 295 | المهمة | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 301 | المهمة محفوظة في notification_outbox. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 302 | الحالة | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 312 | التقط العامل المهمة (تغيّرت حالتها من pending). | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 313 | الحالة | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 319 | المهمة ما زالت pending: العامل لم يلتقطها في زمن الفحص. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 320 | الحالة | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 328 | أرسل العامل الطلب إلى Firebase. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 329 | المهام | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 335 | Firebase قبل الطلب (قبول الطلب لا يعني وصول الإشعار). | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 336 | الحالة | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 343 | توقف الإرسال قبل نجاح الطلب. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 350 | فشل الإرسال بسبب مسجّل في المهمة: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 350 | بلا رسالة | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 351 | الحالة | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 358 | لم يصل الإرسال بعد: المهمة لم تُنهَ. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 365 | لا استجابة Firebase بعد. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 376 | سجّل عامل الخدمة استقبال حدث Push. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 384 | الاختبار المحلي لا يمر عبر Firebase: وصول Push الحقيقي لم يُختبر. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 385 | التفصيل | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 392 | لم يصل دليل استقبال Push خلال المهلة. قد يكون التطبيق مغلقاً أو الاشتراك غير صالح. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 393 | الانتظار | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 393 | } ثانية` | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 400 | لم تُرسل مهمة، فلا شيء يُنتظر. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 410 | نفّذ عامل الخدمة showNotification. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 418 | فشل تنفيذ showNotification داخل عامل الخدمة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 426 | نفّذ العامل العرض في اختبار محلي (بلا Firebase). | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 427 | التفصيل | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 435 | لم يُثبت العرض: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 436 | لم يُسجَّل أي تنفيذ لعرض الإشعار. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 446 | سُجّل الضغط على الإشعار وفتح المسار. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 453 | لم يُضغط الإشعار بعد: فتح المسار غير مثبت. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.push.ts | 462 | على iOS بلا تثبيت لا يوجد Push خارج التطبيق: الحالة غير قابلة للاختبار هنا. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.report.ts | 43 | } مللي ثانية` | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.report.ts | 45 | } ثانية` | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.report.ts | 78 | # Aani Notification Diagnostics — فحص نظام الإشعارات | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.report.ts | 80 | - المعرّف: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.report.ts | 81 | - معرّف الاختبار: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.report.ts | 82 | - الوقت: ${…} ← ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.report.ts | 83 | - المدة: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.report.ts | 84 | - النتيجة: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.report.ts | 85 | - الجهاز: ${…} · ${…} ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.report.ts | 86 | - وضع العرض: ${…} · HTTPS: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.report.ts | 86 | نعم | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.report.ts | 86 | لا | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.report.ts | 87 | - الإذن: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.report.ts | 89 | ## المراحل | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.report.ts | 98 | ## الأسباب (بالدليل) | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.report.ts | 100 | - لا سبب مسجّل من الأدلة المتاحة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.report.ts | 107 | - دليل: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.report.ts | 109 | - الإصلاح (${…}): ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.report.ts | 110 | - الملف: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.report.ts | 113 | - آخر مرحلة ناجحة: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.report.ts | 114 | - أول مرحلة غير مكتملة: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.report.ts | 115 | - الأسرار المحذوفة من التقرير: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.security.ts | 8 | [محذوف] | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.security.ts | 55 | خطأ بلا رسالة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.service-worker.ts | 74 | منع تكرار الإشعار | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.service-worker.ts | 75 | حارس التكرار | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.service-worker.ts | 76 | جسر التشخيص | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.service-worker.ts | 101 | لم يُجرَّب الاتصال بعامل الخدمة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.service-worker.ts | 117 | تعذر قراءة التسجيلات: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.service-worker.ts | 123 | تعذر جلب ملف العامل: HTTP ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.service-worker.ts | 128 | تعذر جلب ملف العامل: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.service-worker.ts | 139 | لا عامل خدمة مسجّلاً للمسار المطلوب. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.service-worker.ts | 144 | ردّ عامل الخدمة على رسالة التشخيص. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.service-worker.ts | 147 | لم يردّ عامل الخدمة: النسخة المنشورة قد لا تحمل جسر التشخيص بعد. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.service-worker.ts | 152 | تعذر اختبار العامل: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.service-worker.ts | 164 | المتصفح لا يدعم عامل الخدمة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.service-worker.ts | 172 | لا عامل خدمة مسجّلاً للمسار المطلوب: لا عرض اختباري. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.service-worker.ts | 180 | عامل الخدمة نفّذ showNotification وأعلن النتيجة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.service-worker.ts | 183 | رفض عامل الخدمة العرض: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.service-worker.ts | 185 | لم يعُد عامل الخدمة بأي نتيجة خلال المهلة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.service-worker.ts | 187 | تعذر تنفيذ العرض الاختباري: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 32 | قاعدة البيانات غير مهيأة: تعذر التحقق من الصلاحية. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 41 | الحساب في قائمة مسؤولي الأداة (تحقق خادمي). | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 41 | الحساب ليس في قائمة مسؤولي الأداة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 51 | الحساب مؤسس (تحقق خادمي قائم). | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 51 | الحساب ليس مؤسساً ولا في قائمة مسؤولي الأداة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 57 | تعذر التحقق من الصلاحية: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 60 | تعذر التحقق من الصلاحية: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 85 | قاعدة البيانات غير مهيأة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 86 | لا جلسة نشطة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 94 | تعذر قراءة device_tokens: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 116 | قراءة ${…} صفاً (${…} نشطاً) بصلاحية المستخدم نفسه. | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 116 | } صفاً (${ | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 116 | } نشطاً) بصلاحية المستخدم نفسه.` | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 123 | تعذر قراءة device_tokens: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 145 | قاعدة البيانات غير مهيأة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 152 | دالة فحص الجدولة غير منشورة (ملف SQL الأداة لم يُطبَّق). | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 153 | تعذر قراءة الجدولة: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 158 | لا بيانات جدولة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 162 | لا تفصيل. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 166 | تعذر قراءة الجدولة: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 177 | قراءة notification_outbox تحتاج دالة أداة خادمية: الجدول بلا أي سياسة RLS للمستخدم. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 182 | قاعدة البيانات غير مهيأة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 183 | لا جلسة نشطة. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 190 | دالة قراءة Outbox غير منشورة (ملف SQL الأداة لم يُطبَّق): الحالات غير مقروءة من هنا. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 191 | تعذر قراءة notification_outbox: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 195 | أعاد الخادم نتيجة فارغة لقراءة Outbox. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 209 | قراءة ${…} مهمة حديثة عبر دالة الأداة الخادمية. | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 209 | } مهمة حديثة عبر دالة الأداة الخادمية.` | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 215 | تعذر قراءة notification_outbox: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 255 | قاعدة البيانات غير مهيأة: تقرير محلي فقط. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 262 | تعذر التحقق من الجلسة قبل الحفظ: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 265 | تعذر التحقق من الجلسة قبل الحفظ: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 268 | لا جلسة موثقة: لا حفظ مركزي (سياسات RLS تتطلب معرّف المستخدم). | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 275 | جدول التقارير المركزي غير منشور (ملف SQL الأداة لم يُطبَّق): حفظ محلي فقط. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 278 | رفضت سياسة RLS حفظ التقرير لهذا الحساب: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 280 | تعذر حفظ التقرير مركزياً: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 282 | حُفظ التقرير مركزياً ومحلياً. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/diagnostics.supabase.ts | 284 | تعذر حفظ التقرير مركزياً: ${…} | notifications | ديناميكي (template) | الملف غير محوَّل |
| modules/notification-diagnostics/edge/notification-diagnostics-test.ts | 184 | العامل يبني حمولة FCM من حقول معروفة ولا يمرّر diagnostic_id: لا تُنسب أي نتيجة استقبال إلى هذا التشغيل. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/edge/notification-diagnostics-test.ts | 213 | اختبار إشعارات آني | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/edge/notification-diagnostics-test.ts | 213 | إشعار تشخيصي بلا محتوى خاص. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/edge/notification-diagnostics-test.ts | 218 | اختبار إشعارات آني | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/edge/notification-diagnostics-test.ts | 219 | إشعار تشخيصي بلا محتوى خاص. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/edge/notification-diagnostics-test.ts | 239 | قبل FCM الطلب. الوصول والظهور يحتاج حدثاً من عامل الخدمة، ولا يُدَّعى هنا. | notifications | literal عربي | الملف غير محوَّل |
| modules/notification-diagnostics/edge/notification-diagnostics-test.ts | 240 | رفض FCM الطلب (HTTP ${…}). | notifications | ديناميكي (template) | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 119 | منح تجريبي عبر لوحة الإدارة | admin | literal عربي | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 152 | تعذر التحقق من صلاحية المؤسس: ${…} | admin | toast/alert (ديناميكي) | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 152 | تعذر التحقق من صلاحية المؤسس: ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 178 | ${…}: ${…} | admin | toast/alert (ديناميكي) | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 180 | السجل المالي | admin | literal عربي | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 181 | عمليات الشحن | admin | literal عربي | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 182 | الاستردادات | admin | literal عربي | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 183 | الاشتراكات | admin | literal عربي | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 184 | الحملات الترويجية | admin | literal عربي | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 185 | إجراءات المسؤول | admin | literal عربي | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 200 | الإجماليات المالية | admin | literal عربي | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 221 | حزم الشحن: ${…} | admin | toast/alert (ديناميكي) | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 221 | حزم الشحن: ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 225 | حزم الاشتراك: ${…} | admin | toast/alert (ديناميكي) | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 225 | حزم الاشتراك: ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 229 | حزم الترويج: ${…} | admin | toast/alert (ديناميكي) | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 229 | حزم الترويج: ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 242 | جاري التحقق من صلاحية المؤسس... | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 255 | لوحة إدارة Sandbox التجريبية | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 260 | غير مصرح لك بالدخول إلى لوحة إدارة Sandbox. هوية المؤسس تُثبت من جلسة موثقة وصلاحية خادم فقط. | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 281 | تم منح ${…} عملة تجريبية | admin | toast/alert (ديناميكي) | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 281 | تم منح ${…} عملة تجريبية | admin | ديناميكي (template) | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 281 | } عملة تجريبية` | admin | literal عربي | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 286 | منح تجريبي عبر لوحة الإدارة | admin | literal عربي | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 289 | فشل المنح | admin | literal عربي | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 292 | خطأ غير متوقع أثناء المنح: ${…} | admin | toast/alert (ديناميكي) | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 292 | خطأ غير متوقع أثناء المنح: ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 306 | تم الاسترداد التجريبي | admin | toast/alert | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 309 | فشل الاسترداد | admin | literal عربي | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 312 | خطأ غير متوقع أثناء الاسترداد: ${…} | admin | toast/alert (ديناميكي) | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 312 | خطأ غير متوقع أثناء الاسترداد: ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 321 | معرف المستخدم مطلوب لتفعيل الاشتراك | admin | toast/alert | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 338 | تم تفعيل الاشتراك التجريبي | admin | toast/alert | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 341 | فشل التفعيل | admin | literal عربي | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 344 | خطأ غير متوقع أثناء التفعيل: ${…} | admin | toast/alert (ديناميكي) | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 344 | خطأ غير متوقع أثناء التفعيل: ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 358 | تم إلغاء الاشتراك التجريبي | admin | toast/alert | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 361 | فشل الإلغاء | admin | literal عربي | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 364 | خطأ غير متوقع أثناء الإلغاء: ${…} | admin | toast/alert (ديناميكي) | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 364 | خطأ غير متوقع أثناء الإلغاء: ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 381 | تم تجديد الاشتراك التجريبي | admin | toast/alert | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 384 | فشل التجديد | admin | literal عربي | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 387 | خطأ غير متوقع أثناء التجديد: ${…} | admin | toast/alert (ديناميكي) | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 387 | خطأ غير متوقع أثناء التجديد: ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 396 | معرف المستخدم مطلوب لإنشاء الحملة | admin | toast/alert | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 400 | معرف الهدف (المنشور/الريل) مطلوب لإنشاء الحملة | admin | toast/alert | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 417 | تم إنشاء الحملة الترويجية التجريبية | admin | toast/alert | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 420 | فشل إنشاء الحملة | admin | literal عربي | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 423 | خطأ غير متوقع أثناء إنشاء الحملة: ${…} | admin | toast/alert (ديناميكي) | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 423 | خطأ غير متوقع أثناء إنشاء الحملة: ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 437 | انتهت الحملة: ${…} | admin | toast/alert (ديناميكي) | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 437 | انتهت الحملة: ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 440 | فشل إنهاء الحملة | admin | literal عربي | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 443 | خطأ غير متوقع أثناء إنهاء الحملة: ${…} | admin | toast/alert (ديناميكي) | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 443 | خطأ غير متوقع أثناء إنهاء الحملة: ${…} | admin | ديناميكي (template) | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 462 | لوحة إدارة Sandbox التجريبية | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 464 | بيئة تجريبية معزولة تمامًا عن الإنتاج؛ لا بوابة دفع حقيقية، ولا أرصدة أو شعبية حقيقية. | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 468 | فحص نظام الإشعارات (أداة تشخيص مستقلة) | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 474 | منح عملات تجريبية | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 475 | مراجعة الشحن والاسترداد | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 476 | الاشتراكات | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 477 | الترويج | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 478 | السجلات والتدقيق | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 484 | معرف المستخدم | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 492 | المبلغ | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 501 | السبب | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 508 | منح | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 514 | عمليات الشحن التجريبية | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 518 | المستخدم | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 519 | الباقة | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 520 | المبلغ | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 521 | الحالة | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 522 | تمت المحاكاة | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 523 | وقت الإنشاء | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 533 | نعم | admin | literal عربي | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 533 | لا | admin | literal عربي | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 545 | استرداد تجريبي من لوحة الإدارة | admin | literal عربي | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 548 | استرداد | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 553 | حزم الشحن المتاحة (للمستخدمين) | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 562 | عملة | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 575 | معرف المستخدم للتفعيل | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 589 | عملة × | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 589 | يوم | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 593 | تفعيل | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 601 | اشتراكات المستخدمين التجريبية | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 605 | المستخدم | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 606 | الحزمة | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 607 | الحالة | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 608 | العملات المدفوعة | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 609 | انتهاء | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 610 | إجراء | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 625 | إلغاء | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 628 | تجديد | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 644 | معرف المستخدم | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 652 | معرف الهدف (منشور/ريل) | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 666 | عملة × | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 666 | يوم | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 674 | إنشاء حملة | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 682 | حملات الترويج التجريبية | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 686 | المستخدم | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 687 | النوع / الهدف | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 688 | الحالة | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 689 | العملات المخصومة | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 690 | انتهاء | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 691 | إجراء | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 706 | إنهاء | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 708 | فشل تجريبي | admin | literal عربي | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 709 | فشل | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 726 | السجل المالي (Ledger) | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 732 | النوع | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 733 | المبلغ | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 734 | المرجع | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 735 | الوقت | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 753 | إجراءات المسؤول (تدقيق) | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 759 | الفاعل | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 760 | الإجراء | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 761 | النتيجة | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 762 | الوقت | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 781 | الاستردادات التجريبية | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 787 | عملية الشحن | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 788 | المستخدم | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 789 | المبلغ | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 790 | السبب | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 791 | الوقت | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 812 | إجمالي الأرصدة المضافة | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 820 | إجمالي الأرصدة المسحوبة | admin | JSX | الملف غير محوَّل |
| pages/AdminSandbox.tsx | 828 | صافي الرصيد المسجَّل | admin | JSX | الملف غير محوَّل |
| pages/AuthPage.tsx | 519 | تواصل مع دعم آني Aani | auth | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/AuthPage.tsx | 520 | مرحباً فريق دعم آني، أود التواصل بخصوص: --- معلومات حسابي (إن وجدت): - البريد الإلكتروني: - اسم المستخدم: وصف المشكلة/الاستفسار: | auth | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/MessagesPage.tsx | 293 | فيديو | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 293 | صوتية | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 297 | مكالمة مكتملة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 298 | تم رفض المكالمة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 299 | خط مشغول | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 300 | مكالمة فائتة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 534 | تعذر تشغيل الرسالة الصوتية، اضغط لإعادة المحاولة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 534 | إيقاف الرسالة الصوتية | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 534 | تشغيل الرسالة الصوتية | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 548 | موضع الرسالة الصوتية | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 549 | ${…} من ${…} | messages | سمة JSX (ديناميكي) | الملف غير محوَّل |
| pages/MessagesPage.tsx | 549 | } من ${ | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 645 | 1 ساعة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 646 | 5 ساعات | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 647 | 10 ساعات | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 648 | 24 ساعة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 649 | 7 أيام | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 650 | إيقاف المؤقت | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 653 | إيقاف التشغيل | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 654 | 24 ساعة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 655 | 7 أيام | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 656 | 90 يوماً | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 998 | قيد الإرسال | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 998 | قيد الإرسال | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1001 | تعذر الإرسال | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1001 | تعذر الإرسال | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1004 | تمت القراءة | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1004 | تمت القراءة | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1007 | تم التوصيل | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1007 | تم التوصيل | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1009 | تم الإرسال | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1009 | تم الإرسال | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1033 | ابدأ محادثة جديدة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1045 | ملصق | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1046 | رسالة صوتية | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1048 | مكالمة ${…} · ${…} | messages | ديناميكي (template) | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1050 | سجل مكالمة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1051 | مستند: ${…} | messages | ديناميكي (template) | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1052 | موقع: ${…} | messages | ديناميكي (template) | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1052 | موقع | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1056 | صورة مؤقتة · تم الفتح | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1056 | صورة مؤقتة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1057 | صور | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1057 | صورة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1058 | مشاركة منشور | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1059 | رد على قصة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1060 | أشار إليك في قصة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1061 | أرسل قصة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1062 | رسالة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1063 | أنت: ${…} | messages | ديناميكي (template) | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1078 | ملصق | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1079 | رسالة صوتية | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1081 | مكالمة ${…} · ${…} | messages | ديناميكي (template) | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1083 | سجل مكالمة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1084 | مستند: ${…} | messages | ديناميكي (template) | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1085 | موقع: ${…} | messages | ديناميكي (template) | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1085 | موقع | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1088 | صورة مؤقتة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1089 | صور | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1089 | صورة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1090 | مشاركة منشور | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1091 | رد على قصة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1092 | أشار إليك في قصة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1093 | أرسل قصة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1094 | رسالة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1121 | الآن | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1122 | }د` | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1124 | }س` | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1126 | }ي` | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1137 | } بايت` | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1138 | } كيلوبايت` | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1139 | } ميغابايت` | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1951 | هذا الحساب غير متوفر | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 1952 | هذا الحساب غير متوفر | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 2027 | تعذر تحميل المحادثات الآن. حاول مرة أخرى. | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 2650 | [messages] تعذر إرسال حدث ${…}: | messages | ديناميكي (template) | الملف غير محوَّل |
| pages/MessagesPage.tsx | 2653 | [messages] تعذر إرسال حدث ${…}: | messages | ديناميكي (template) | الملف غير محوَّل |
| pages/MessagesPage.tsx | 2970 | [messages] تعذر إرسال حدث مؤجل ${…}: | messages | ديناميكي (template) | الملف غير محوَّل |
| pages/MessagesPage.tsx | 2973 | [messages] تعذر إرسال حدث مؤجل ${…}: | messages | ديناميكي (template) | الملف غير محوَّل |
| pages/MessagesPage.tsx | 2995 | [messages] تعذر الاتصال بقناة المحادثة (${…}): | messages | ديناميكي (template) | الملف غير محوَّل |
| pages/MessagesPage.tsx | 3436 | تعذر البحث عن الحسابات الآن. | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 3505 | صيغة التسجيل الصوتي غير مدعومة على هذا الجهاز. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 3562 | لم يُسجَّل صوت. أعد التسجيل. | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 3563 | تعذر تجهيز الرسالة الصوتية. التسجيل محفوظ ويمكنك إعادة المحاولة. | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 3604 | تعذر إرسال الرسالة الصوتية. تحقق من الاتصال وحاول مرة أخرى. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 3683 | تعذر تسجيل الصوت. تحقق من إذن الميكروفون. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 3699 | صيغة التسجيل الصوتي غير مدعومة على هذا الجهاز. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 3704 | لم يتم تسجيل صوت. اضغط مطولاً على الميكروفون ثم حاول مرة أخرى. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 3720 | يرجى السماح بالوصول إلى الميكروفون من إعدادات المتصفح لإرسال البصمة الصوتية | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 3724 | تعذر بدء التسجيل الصوتي. حاول مرة أخرى وتحقق من إعدادات المتصفح. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 3732 | افتح محادثة مقبولة واتصل بالإنترنت لتسجيل رسالة صوتية. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 3817 | لا يمكن تعديل هذا النوع من الرسائل. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 3840 | تم تعديل الرسالة | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 3843 | تعذر تعديل الرسالة. تأكد من تطبيق صلاحيات تعديل الرسائل في Supabase. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 3890 | تعذر إرسال الرسالة. تحقق من الاتصال وحاول مرة أخرى. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 3899 | تعذر إرسال الملصق. تحقق من قبول طلب المراسلة والاتصال. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 3904 | بيانات الملصق كبيرة جداً. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 3921 | تعذر إرسال الملصق. تحقق من الاتصال وحاول مرة أخرى. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4041 | قاعدة البيانات غير مهيأة. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4063 | تم قبول طلب المراسلة ونقل المحادثة إلى الرسائل | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4065 | تم رفض طلب المراسلة | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4070 | تعذر تحديث الطلب. تأكد من تطبيق ترحيل طلبات المراسلة في Supabase. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4080 | قاعدة البيانات غير مهيأة. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4097 | تم حذف المحادثة نهائياً | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4100 | تعذر حذف المحادثة. تأكد من تطبيق ترحيل طلبات المراسلة في Supabase. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4195 | قاعدة البيانات غير مهيأة. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4220 | تمت إعادة إرسال العنصر | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4224 | تعذرت إعادة إرسال العنصر. تحقق من الاتصال وحاول مجدداً. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4251 | قاعدة البيانات غير مهيأة. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4262 | تم إيقاف مؤقت الرسائل | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4262 | تم تحديث مؤقت المحادثة للرسائل الجديدة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4265 | تعذر تحديث المؤقت. تأكد من تطبيق تحديث الرسائل المؤقتة في Supabase. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4274 | قاعدة البيانات غير مهيأة. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4284 | تم إيقاف المؤقت العام | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4284 | تم تطبيق المؤقت العام على الرسائل الجديدة في جميع المحادثات | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4287 | تعذر تحديث المؤقت العام. تحقق من تطبيق تحديث الرسائل في قاعدة البيانات. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4331 | تم إلغاء تثبيت المحادثة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4331 | تم تثبيت المحادثة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4343 | تم إلغاء أرشفة المحادثة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4343 | تمت أرشفة المحادثة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4349 | قاعدة البيانات غير مهيأة. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4359 | تم كتم المحادثة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4359 | تم إلغاء كتم المحادثة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4362 | تعذر إلغاء كتم المحادثة. | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4362 | تعذر كتم المحادثة. | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4376 | قاعدة البيانات غير مهيأة. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4380 | هل تريد حظر ${…}؟ سيُمنع الحساب من التواصل معك. | messages | ديناميكي (template) | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4380 | }؟ سيُمنع الحساب من التواصل معك.` | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4394 | تم حظر الحساب | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4397 | تعذر حظر الحساب. تحقق من تطبيق تحديث إجراءات مشاهدي الستوري. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4404 | ما سبب الإبلاغ عن ${…}؟ | messages | ديناميكي (template) | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4404 | }؟` | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4408 | اكتب سبباً للإبلاغ عن الحساب. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4412 | يجب ألا يتجاوز سبب البلاغ 1000 حرف. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4425 | سبق أن أبلغت عن هذا الحساب. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4429 | تم إرسال البلاغ لمراجعة الحساب. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4432 | تعذر إرسال البلاغ. تحقق من تطبيق تحديث إجراءات مشاهدي الستوري. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4442 | قاعدة البيانات غير مهيأة. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4470 | تم حذف المحادثة لدى الجميع | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4470 | تم حذف المحادثة من قائمتك | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4473 | تعذر حذف المحادثة. تأكد من تطبيق تحديث أدوات المحادثات في Supabase. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4520 | قاعدة البيانات غير مهيأة. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4581 | } · مكالمة ${ | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4583 | سجل مكالمة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4585 | رسالة صوتية | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4587 | صورة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4589 | ملصق | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4591 | مستند: ${…} | messages | ديناميكي (template) | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4593 | موقع: ${…}, ${…}${…} | messages | ديناميكي (template) | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4597 | مشاركة منشور | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4599 | أشار إليك في قصة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4600 | أرسل قصة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4605 | تم نسخ الرسالة | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4608 | تعذر النسخ. اسمح بالوصول إلى الحافظة وحاول مرة أخرى. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4615 | قاعدة البيانات غير مهيأة. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4618 | ما سبب الإبلاغ عن هذه الرسالة؟ | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4622 | اكتب سبباً للإبلاغ عن الرسالة. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4626 | يجب ألا يتجاوز سبب البلاغ 1000 حرف. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4640 | تم إرسال بلاغ الرسالة للمراجعة. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4644 | سبق أن أبلغت عن هذه الرسالة. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4660 | قاعدة البيانات غير مهيأة. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4664 | يمكن لمرسل الرسالة فقط حذفها لدى الجميع. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4693 | تم حذف الرسالة لدى الجميع | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4693 | تم حذف الرسالة من محادثتك | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4696 | تعذر حذف الرسالة. تأكد من تطبيق تحديث تفاعلات الرسائل في Supabase. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4724 | لا يمكن أن تتجاوز الرسالة 4000 حرفاً. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4728 | قاعدة البيانات غير مهيأة. | messages | toast/alert | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4754 | أُرسلت الرسالة إلى ${…} وتعذر إرسالها إلى ${…}. يمكنك إعادة المحاولة للمحددين. | messages | toast/alert (ديناميكي) | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4754 | أُرسلت الرسالة إلى ${…} وتعذر إرسالها إلى ${…}. يمكنك إعادة المحاولة للمحددين. | messages | ديناميكي (template) | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4754 | } وتعذر إرسالها إلى ${ | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4754 | }. يمكنك إعادة المحاولة للمحددين.` | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4756 | تم إرسال الرسالة إلى ${…} من المتابعين المتبادلين. | messages | toast/alert (ديناميكي) | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4756 | تم إرسال الرسالة إلى ${…} من المتابعين المتبادلين. | messages | ديناميكي (template) | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4756 | } من المتابعين المتبادلين.` | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4796 | ابحث | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4797 | ابحث في المحادثات | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4800 | مسح البحث | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4808 | خيارات الرسائل | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4819 | قائمة الحساب | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4828 | الحساب الحالي | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4857 | أقسام الرسائل | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4858 | الرسائل | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4863 | الطلبات | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4872 | إعادة المحاولة | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4933 | عرض قصة ${…} | messages | ديناميكي (template) | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4950 | متصل الآن | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4973 | مثبتة | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4974 | مكتومة | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4982 | جاري الكتابة... | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4986 | رسالة غير مقروءة | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 4998 | إرسال رسالة | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5008 | رسائلك | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5009 | أرسل صوراً ورسائل خاصة مع الأصدقاء. | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5010 | إرسال رسالة | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5015 | العودة إلى قائمة الرسائل | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5033 | المحادثة | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5039 | اتصال صوتي أو فيديو | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5047 | خيارات المحادثة | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5062 | ابحث في المحادثة | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5063 | ابحث في رسائل المحادثة | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5077 | النتيجة السابقة | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5078 | النتيجة التالية | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5079 | إغلاق البحث | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5181 | تعذر تحميل رسائل المحادثة الآن. | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5182 | إعادة المحاولة | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5187 | تعذر تحميل الرسائل الأقدم الآن. | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5188 | إعادة المحاولة | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5192 | أرسل أول رسالة لبدء المحادثة. | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5233 | رسالة محذوفة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5238 | رسالة محذوفة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5246 | لم تعد هذه الرسالة متاحة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5288 | أشرت إلى صديق في قصتك | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5288 | تمت الإشارة إليك | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5350 | مكالمة ${…} | messages | ديناميكي (template) | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5350 | سجل مكالمة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5352 | بيانات المكالمة غير متاحة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5356 | المدة | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5363 | إعادة الاتصال، مكالمة ${…} | messages | سمة JSX (ديناميكي) | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5384 | إعادة الاتصال | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5427 | الموقع | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5465 | أرسل لك قصة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5474 | تفاعلات الرسالة | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5480 | ${…}، ${…} تفاعل | messages | سمة JSX (ديناميكي) | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5480 | }، ${ | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5480 | } تفاعل` | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5504 | جارٍ رفع الصور | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5504 | تم رفع الصور | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5510 | صورة مرسلة ${…} | messages | سمة JSX (ديناميكي) | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5520 | جارٍ رفع الصور | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5540 | جاري الكتابة | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5549 | إجراء طلب المراسلة | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5552 | تم رفض طلب المراسلة | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5573 | يرغب في مراسلتك | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5580 | حذف المحادثة | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5585 | قبول | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5588 | رفض | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5597 | طلب المراسلة بانتظار القبول. لا يمكنك إرسال رسائل أخرى الآن. | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5598 | تم رفض طلب المراسلة؛ لا يمكنك إرسال رسائل في هذه المحادثة. | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5627 | تعذر تجهيز الرسالة الصوتية | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5628 | التسجيل محفوظ. أعد المحاولة أو احذفه. | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5637 | جارٍ التحويل... | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5637 | إعادة المحاولة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5645 | حذف | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5653 | تعديل الرسالة | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5654 | سيتم حفظ التغييرات على رسالتك | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5658 | إلغاء التعديل | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5675 | الرد على | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5692 | إلغاء الرد | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5698 | تسجيل رسالة صوتية | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5703 | إلغاء التسجيل الصوتي | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5704 | إلغاء التسجيل | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5712 | الميكروفون | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5712 | جارٍ التسجيل | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5721 | التسجيل نشط | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5728 | المرفقات | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5759 | عدّل رسالتك... | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5759 | اكتب رسالة... | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5760 | تعديل الرسالة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5760 | اكتب رسالة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5770 | إيموجي وملصقات | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5782 | اضغط مطولاً لتسجيل رسالة صوتية | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5783 | اضغط مطولاً لتسجيل رسالة صوتية | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5789 | اختيار صورة أو التقاط صورة | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5797 | حفظ التعديل | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5797 | إرسال الرسالة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5798 | حفظ التعديل | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5888 | خيارات المحادثة | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5909 | إجراءات المحادثة | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5916 | البحث | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5919 | مؤقت (محادثة مؤقتة) | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5922 | عرض الوسائط | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5925 | عرض المشاركات | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5931 | الحظر | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5937 | الإبلاغ | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5943 | الحذف | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5949 | العودة إلى خيارات المحادثة | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5950 | محادثة مؤقتة | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5954 | اختر مدة اختفاء الرسائل الجديدة في هذه المحادثة. | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5967 | يسري المؤقت على الرسائل التي تُرسل بعد تفعيل المدة. | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5981 | معاينة عنصر مشترك | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5981 | عرض الوسائط | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5981 | عرض المشاركات | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5988 | العودة إلى المعرض | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5988 | إغلاق المعرض | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 5995 | إعادة إرسال العنصر | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6001 | الانتقال إلى الرسالة الأصلية | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6007 | معاينة الوسائط | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6007 | معاينة المشاركة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6007 | عرض الوسائط | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6007 | عرض المشاركات | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6014 | معاينة فيديو مشترك | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6016 | معاينة صورة مشتركة | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6036 | معاينة فيديو مشترك | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6036 | معاينة صورة مشتركة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6045 | صورة مشتركة في المحادثة | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6089 | إعادة إرسال العنصر | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6090 | إغلاق | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6138 | جارٍ الإرسال... | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6138 | إرسال | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6173 | تفاعلات سريعة | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6181 | تفاعل ${…} | messages | سمة JSX (ديناميكي) | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6192 | فتح منتقي الإيموجي الكامل | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6205 | خيارات حذف الرسالة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6205 | إجراءات الرسالة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6222 | تعديل | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6236 | رد | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6240 | نسخ | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6242 | يمكن الإبلاغ عن رسائل الطرف الآخر فقط | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6244 | إبلاغ | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6248 | حذف | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6253 | حذف الرسالة | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6256 | الحذف لدي | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6263 | يمكن لمرسل الرسالة فقط حذفها لدى الجميع | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6267 | الحذف لدى الجميع | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6270 | رجوع | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6321 | إجراءات محادثة ${…} | messages | سمة JSX (ديناميكي) | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6327 | إلغاء التثبيت | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6327 | تثبيت | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6331 | إلغاء الأرشفة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6331 | أرشفة | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6335 | إلغاء الكتم | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6335 | كتم | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6339 | حظر | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6343 | إبلاغ | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6347 | حذف | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6364 | حذف المحادثة؟ | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6366 | اختر طريقة حذف محادثتك مع | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6387 | حذف لدي | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6388 | حذف لدى الجميع | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6389 | الحذف لدى الجميع يزيل كل رسائل هذه المحادثة للطرفين. | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6390 | إلغاء | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6400 | رسالة جديدة | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6401 | إغلاق | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6404 | إلى: | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6409 | ابحث عن حساب | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6455 | خيارات الرسائل | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6456 | إغلاق | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6461 | رسالة جماعية | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6466 | مؤقت المحادثات | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6471 | المحادثات المؤرشفة | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6496 | رسالة جماعية | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6497 | إغلاق | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6509 | تحديد الكل | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6511 | محدد | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6550 | اكتب رسالتك... | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6551 | نص الرسالة الجماعية | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6558 | إرسال الرسالة الجماعية | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6561 | جارٍ الإرسال... | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6561 | إرسال | messages | literal عربي | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6580 | مؤقت المحادثات | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6581 | إغلاق | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6584 | اختر مدة حذف الرسائل الجديدة تلقائياً في جميع محادثاتك. | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6597 | يسري الاختيار على الرسائل الجديدة في جميع المحادثات. | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6615 | المحادثات المؤرشفة | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6616 | إغلاق | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6618 | تبقى المحادثات هنا بهدوء حتى عند وصول رسائل جديدة. | messages | JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6657 | إلغاء أرشفة ${…} | messages | سمة JSX (ديناميكي) | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6658 | إلغاء الأرشفة | messages | سمة JSX | الملف غير محوَّل |
| pages/MessagesPage.tsx | 6661 | تم إلغاء أرشفة المحادثة | messages | toast/alert | الملف غير محوَّل |
| pages/MfaChallengePage.tsx | 71 | التحقق بخطوتين | common | JSX | الملف غير محوَّل |
| pages/MfaChallengePage.tsx | 73 | أدخل الرمز المكوّن من ستة أرقام من تطبيق المصادقة (Google Authenticator أو Apple Passwords أو ما يعادلهما). | common | JSX | الملف غير محوَّل |
| pages/MfaChallengePage.tsx | 77 | رمز التحقق | common | JSX | الملف غير محوَّل |
| pages/MfaChallengePage.tsx | 94 | جارٍ التحقق... | common | literal عربي | الملف غير محوَّل |
| pages/MfaChallengePage.tsx | 94 | تحقق | common | literal عربي | الملف غير محوَّل |
| pages/MfaChallengePage.tsx | 99 | فقدت جهاز المصادقة؟ | common | JSX | الملف غير محوَّل |
| pages/MfaChallengePage.tsx | 104 | تسجيل الخروج | common | JSX | الملف غير محوَّل |
| pages/PostDetailPage.tsx | 124 | هذا المنشور غير متاح. | common | JSX | الملف غير محوَّل |
| pages/ProfilePage.tsx | 334 | صورة ${…} | profile | سمة JSX (ديناميكي) | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 341 | صورة ${…} | profile | سمة JSX (ديناميكي) | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 346 | إغلاق معاينة الصورة | profile | سمة JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 364 | المنشورات | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 376 | الفيديو | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 386 | إعادات النشر | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 395 | المنشورات المشار فيها | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 406 | تبويبات الملف الشخصي | profile | سمة JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 459 | المنشور | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 460 | المجموعة | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 461 | القصة | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 606 | لا جلسة؛ لم يُحفظ موضع الوردة. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 618 | حُفظ موضع الوردة وحجمها. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 1086 | تعذر تحميل المنشورات المشار فيها. أعد المحاولة. | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 1362 | تعذر تحميل بيانات الحساب. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 1440 | تعذر تحميل بيانات الحسابات. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 1544 | عدد المجموعات أكبر من الحد الذي يمكن تحميله. | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 1549 | تعذر تحميل مجموعات أبرز القصص كاملة. | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 1568 | عدد قصص أبرز القصص أكبر من الحد الذي يمكن تحميله. | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 1589 | تعذر تحميل مجموعات القصص: ${…} | profile | toast/alert (ديناميكي) | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 1589 | تعذر تحميل مجموعات القصص: ${…} | profile | ديناميكي (template) | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 1593 | تعذر تحميل قصص أبرز القصص: ${…} | profile | toast/alert (ديناميكي) | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 1593 | تعذر تحميل قصص أبرز القصص: ${…} | profile | ديناميكي (template) | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 1701 | سيتمكن هذا الحساب من رؤية قصصك مجدداً. | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 1701 | لن يتمكن هذا الحساب من رؤية قصصك. | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 1704 | تعذر تحديث إعداد إخفاء الستوري. شغّل سكريبت إعدادات الملف الشخصي في Supabase ثم أعد المحاولة. | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 1712 | هل تريد حظر ${…}؟ سيؤدي ذلك إلى إلغاء المتابعة ومنع التواصل. | profile | ديناميكي (template) | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 1712 | }؟ سيؤدي ذلك إلى إلغاء المتابعة ومنع التواصل.` | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 1724 | تم حظر الحساب وإلغاء المتابعة. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 1728 | تعذر حظر الحساب. تأكد من تطبيق تحديث الحظر في Supabase. | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 1746 | تم إلغاء الحظر. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 1750 | تعذر إلغاء الحظر. حاول مرة أخرى. | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 1777 | تم إرسال البلاغ لمراجعته. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 1780 | تعذر إرسال البلاغ. تأكد من تطبيق جداول البلاغات في Supabase. | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 1792 | تعذر تحديث خصوصية الحساب | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 1800 | أصبح الحساب خاصاً | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 1800 | أصبح الحساب عاماً | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 1810 | تعذر تحديث خيار إظهار المشاهدات | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 1818 | تم تفعيل إظهار المشاهدات | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 1818 | تم إخفاء المشاهدات | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 1885 | تعذر تحميل رقم الهاتف والموقع الإلكتروني. حاول مرة أخرى. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2009 | حُفظ رقم الدخول بالهاتف. يمكنك الدخول به مع كلمة مرور الحساب — بلا رمز SMS. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2035 | حُذف رقم الدخول بالهاتف. يمكنك إضافته مجدداً في أي وقت. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2050 | لا يوجد بريد مؤكد لهذا الحساب لإرسال رابط التحقق. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2060 | أرسلنا رابط تحقق إلى بريد الحساب. افتح الرابط لتعيين كلمة المرور. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2062 | تعذر إرسال رابط التحقق. حاول مرة أخرى. | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2083 | اختر كلمة مرور من ${…} أحرف على الأقل. | profile | toast/alert (ديناميكي) | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2083 | اختر كلمة مرور من ${…} أحرف على الأقل. | profile | ديناميكي (template) | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2083 | } أحرف على الأقل.` | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2087 | كلمتا المرور الجديدتان غير متطابقتين. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2091 | أدخل كلمة المرور الحالية للتحقق. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2100 | تعذر تحديد طريقة التحقق من الحساب. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2123 | تم تحديث كلمة المرور. جلستك ما زالت قائمة. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2125 | تعذر تحديث كلمة المرور. تحقق من كلمة المرور الحالية. | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2144 | تم تعطيل الحساب مؤقتاً، لكن تعذر إلغاء تسجيل هذا الجهاز من الإشعارات ولم تُنهَ الجلسة. أعد المحاولة. | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2150 | تم تعطيل الحساب مؤقتاً وإنهاء الجلسات الأخرى. سجّل الدخول مجدداً لإعادة تفعيله. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2153 | تعذر تعطيل الحساب مؤقتاً. | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2160 | حذف | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2181 | تم حذف الحساب نهائياً وإدراج وسائطه في طابور الحذف. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2186 | تعذر حذف الحساب. لم يُحذف الحساب ولم تُحذف وسائطه؛ حاول مجددًا أو تواصل مع الدعم. | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2203 | تم إلغاء حظر الحساب. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2206 | تعذر إلغاء الحظر. طبّق تحديث إعدادات الخصوصية في Supabase ثم حاول مجدداً. | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2229 | تم إلغاء إخفاء القصص عن الحساب. | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2229 | تم إلغاء كتم المحادثة. | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2232 | تعذر إلغاء إخفاء القصص. حاول مرة أخرى. | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2249 | تعذر تسجيل الخروج من هذا الجهاز. | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2262 | أُرسل هذا البلاغ؛ غيّر الوصف لإرسال بلاغ جديد. | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2267 | اكتب وصفاً للمشكلة (5 أحرف على الأقل). | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2271 | الوصف أطول من 2000 حرف. | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2276 | صيغة الصورة غير مدعومة (JPEG أو PNG أو WebP فقط). | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2280 | حجم الصورة يتجاوز 5 ميغابايت. | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2312 | أُرسل البلاغ، وحالته الآن: جديد. | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2316 | تعذّر إرسال البلاغ. | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2347 | اختر صورة بصيغة JPEG أو PNG أو HEIC. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2372 | تعذر تجهيز الصورة. جرّب صورة أخرى. | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2422 | انتظر انتهاء تجهيز الصورة قبل الحفظ. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2426 | اعتمد قصاصة الصورة الشخصية أو ألغِها قبل الحفظ. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2430 | اتصال قاعدة البيانات غير متاح. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2438 | أدخل اسماً لا يتجاوز 120 حرفاً. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2447 | أدخل تاريخ ميلاد صالحاً. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2508 | لم يُرجِع رفع ${…} رابطاً صالحاً للملف. | profile | ديناميكي (template) | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2508 | الصورة الشخصية | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2508 | الغلاف | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2508 | } رابطاً صالحاً للملف.` | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2528 | خطأ غير معروف | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2530 | تعذر الاتصال بخدمة الرفع. تأكد من تسجيل الدخول وحاول مرة أخرى. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2532 | فشل رفع الصورة إلى خدمة التخزين. تحقق من اتصالك وحاول مرة أخرى. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2534 | حجم الصورة يتجاوز الحد المسموح. اختر صورة أصغر. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2536 | فشل الرفع: لم يُستلم رابط صحيح من خدمة التخزين. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2538 | فشل رفع الصورة: ${…} | profile | toast/alert (ديناميكي) | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2538 | فشل رفع الصورة: ${…} | profile | ديناميكي (template) | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2601 | تم حفظ تعديلات الملف الشخصي. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2603 | تم حفظ بقية التعديلات، لكن موضع الغلاف لم يُحفظ لعدم توفر أعمدته في قاعدة البيانات. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2619 | اسم المستخدم مستخدم بالفعل. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2621 | تعذر حفظ بيانات الملف الجديدة. طبّق ترحيل بيانات الملف الشخصي في Supabase ثم حاول مجدداً. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2625 | تعذر حفظ تعديلات الملف الشخصي. حاول مرة أخرى. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2647 | اتصال قاعدة البيانات غير متاح. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2658 | طبّق ترحيل إعادة ترتيب محتوى الملف الشخصي في Supabase أولاً. | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2659 | تعذر حفظ الترتيب الجديد. حاول مرة أخرى. | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2661 | تم حفظ الترتيب الجديد. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2666 | تعذر حفظ الترتيب الجديد. تحقق من الاتصال ثم حاول مرة أخرى. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2690 | اتصال قاعدة البيانات غير متاح. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2704 | طبّق ترحيل إعادة ترتيب قصص أبرز القصص في Supabase أولاً. | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2705 | تعذر حفظ ترتيب القصص. حاول مرة أخرى. | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2707 | تم حفظ ترتيب القصص. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2712 | تعذر حفظ ترتيب القصص. تحقق من الاتصال ثم حاول مرة أخرى. | profile | toast/alert | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2722 | نُقل ${…} إلى الموضع ${…} من ${…}. | profile | ديناميكي (template) | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2722 | } إلى الموضع ${ | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2722 | } من ${ | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2915 | هذا المستخدم غير متوفر | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2924 | إغلاق | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2935 | العودة إلى البحث | profile | سمة JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2959 | اختيار صورة الغلاف | profile | سمة JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2960 | اختيار الصورة الشخصية | profile | سمة JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2972 | إلغاء | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2973 | تعديل الملف الشخصي | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2974 | جارٍ الحفظ… | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2974 | جارٍ تجهيز الصورة… | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2974 | حفظ | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2985 | معاينة صورة الغلاف | profile | سمة JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2989 | تغيير صورة الغلاف | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2989 | إضافة صورة غلاف | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2994 | معاينة الصورة الشخصية | profile | سمة JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2995 | تغيير الصورة الشخصية | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 2995 | إضافة صورة شخصية | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3001 | الاسم الظاهر | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3002 | أدخل اسمك | profile | سمة JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3005 | اسم المستخدم | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3013 | السيرة الذاتية | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3014 | اكتب نبذة عنك... | profile | سمة JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3017 | الوظيفة | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3018 | أضف وظيفتك | profile | سمة JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3019 | إظهار الوظيفة في الملف الشخصي العام | profile | سمة JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3024 | الموقع الجغرافي | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3025 | أضف مدينتك | profile | سمة JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3026 | إظهار المدينة في الملف الشخصي العام | profile | سمة JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3031 | تاريخ الميلاد | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3033 | إظهار تاريخ الميلاد في الملف الشخصي العام | profile | سمة JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3038 | رقم الهاتف | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3039 | أضف رقم هاتفك | profile | سمة JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3040 | إظهار رقم الهاتف في الملف الشخصي العام | profile | سمة JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3045 | الموقع الإلكتروني | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3047 | إظهار الموقع الإلكتروني في الملف الشخصي العام | profile | سمة JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3052 | الرقم التأسيسي | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3054 | إظهار الرقم التأسيسي في الملف الشخصي العام | profile | سمة JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3062 | جارٍ تحميل رقم الهاتف والموقع الإلكتروني… | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3063 | تعذر تحميل رقم الهاتف والموقع الإلكتروني. لا يمكن تعديلهما الآن حفاظاً على القيم المحفوظة. | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3070 | إعادة المحاولة | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3083 | إخفاء الترتيب | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3083 | تعديل المنشورات | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3087 | إعادة ترتيب القصص والمنشورات | profile | سمة JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3088 | اضغط مطولاً على أي مكان في المنشور أو دائرة القصة، ثم اسحب العنصر إلى موضعه الجديد. يُحفظ الترتيب فوراً ويظهر في ملفك الشخصي. | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3092 | أبرز القصص | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3093 | إدارة المجموعات | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3104 | قصص ${…} | profile | سمة JSX (ديناميكي) | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3106 | — القصص | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3107 | إغلاق | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3109 | اضغط مطولاً على دائرة القصة ثم اسحبها لإعادة ترتيبها داخل المجموعة. | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3118 | المنشورات | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3129 | جارٍ حفظ الترتيب… | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3146 | وسم الشعبية | profile | سمة JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3184 | حفظ تعديلات الملف الشخصي | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3184 | المزيد من خيارات الملف الشخصي | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3190 | جارٍ الحفظ... | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3190 | تم | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3199 | خيارات الملف الشخصي | profile | سمة JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3202 | إرسال رسالة | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3206 | إلغاء إخفاء الستوري | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3206 | إخفاء الستوري عن هذا الشخص | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3212 | حظر | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3217 | الإبلاغ | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3227 | الإبلاغ عن | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3228 | اختر سبب البلاغ. سيُرسل إلى فريق المراجعة. | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3232 | سبب الإبلاغ | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3234 | محتوى غير لائق أو سبب آخر | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3235 | انتحال شخصية | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3236 | سبام أو محتوى مزعج | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3237 | مضايقة أو تنمّر | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3238 | خطاب كراهية | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3242 | تفاصيل إضافية (اختياري) | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3243 | أضف تفاصيل تساعدنا في مراجعة البلاغ | profile | سمة JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3246 | إلغاء | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3247 | جارٍ الإرسال… | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3247 | إرسال البلاغ | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3446 | وصف المشكلة | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3458 | اكتب تفاصيل المشكلة هنا... | profile | سمة JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3461 | صورة المشكلة (اختياري) | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3497 | هل يمكنني حذف حسابي من الإعدادات؟ | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3498 | يمكنك حذف حسابك وبياناته نهائياً من «إعدادات الحساب» بعد تأكيد رغبتك في الحذف. | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3504 | سياسة الخصوصية | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3505 | يستخدم التطبيق بيانات الحساب والملف الشخصي والمحتوى الذي تنشئه لتقديم ميزات آني الاجتماعية، مثل المنشورات والرسائل والإشعارات. تُحفظ بيانات التطبيق المرتبطة بال | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3506 | لا تشارك كلمة مرورك مع الآخرين، وتجنّب نشر معلومات شخصية لا ترغب في إتاحتها. استخدم أدوات الخصوصية والإبلاغ داخل التطبيق عند الحاجة. | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3509 | شروط الخدمة | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3510 | باستخدام آني، توافق على احترام حقوق الآخرين وعدم نشر محتوى غير قانوني أو مضلل أو مسيء، وعدم محاولة تعطيل الخدمة أو الوصول غير المصرح به إلى الحسابات والبيانات. | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3511 | أنت مسؤول عن المحتوى الذي تنشره وعن حماية بيانات الدخول إلى حسابك. قد تتغير الميزات أو تتوقف مؤقتاً لأعمال الصيانة أو لأسباب أمنية. | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3513 | هذه معلومات عامة داخل التطبيق وليست استشارة قانونية. راجع الشروط المحدثة عند نشرها رسمياً. | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3518 | آني Aani | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3519 | تواصل اجتماعي يجمعك بمن يهمك. | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3520 | الإصدار v1.0.0 | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3524 | بيانات الدخول | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3527 | البريد الإلكتروني | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3529 | غير مضاف | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3532 | البريد للعرض فقط — لا يمكن تغييره من إعدادات الحساب. | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3537 | رقم الدخول بالهاتف | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3540 | جارٍ التحميل... | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3544 | تعذر التحميل | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3545 | غير مضاف | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3547 | وسيلة دخول إضافية مع كلمة مرور الحساب — بلا رمز SMS. | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3553 | قبل الدخول بالهاتف، عيّن كلمة مرور للحساب من «تعيين كلمة مرور احتياطية» (حسابات Google/Apple). | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3557 | مضاف | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3561 | تغيير كلمة المرور | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3561 | تعيين كلمة مرور احتياطية | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3564 | الأمان | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3566 | الأمان والأجهزة | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3569 | إدارة الحساب | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3570 | تعطيل الحساب | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3571 | إعدادات الحساب: البريد، التحقق بخطوتين، الأجهزة | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3572 | حذف الحساب نهائياً | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3578 | أدخل كلمة المرور الحالية للتحقق منها عند Supabase، ثم كلمة المرور الجديدة مرتين. لا تُخزَّن كلمات المرور في التطبيق، وجلستك تبقى قائمة. | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3580 | كلمة المرور الحالية | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3586 | هذا الحساب مسجّل عبر | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3586 | ولا يملك كلمة مرور محلية. سنرسل رابط تحقق إلى بريد الحساب ( | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3586 | غير متاح | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3586 | ) لتعيين كلمة مرور — بلا ربط هوية جديد وبلا حذف أزرار الدخول. | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3587 | جارٍ الإرسال... | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3587 | إرسال رابط التحقق | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3588 | افتح الرابط في بريدك، ثم عيّن كلمة المرور من النافذة التي ستظهر بعد التحقق. | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3594 | كلمة المرور الجديدة | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3598 | تأكيد كلمة المرور الجديدة | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3606 | جارٍ الحفظ... | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3606 | تحديث كلمة المرور | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3610 | لا تملك كلمة المرور الحالية؟ أرسل رابط تحقق إلى البريد | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3613 | افتح رابط التحقق في بريدك، ثم عيّن كلمة المرور من النافذة التي ستظهر بعد التحقق. | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3619 | الجلسة الحالية | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3622 | هذا الجهاز | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3623 | جارٍ تحميل الجلسة... | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3623 | الجلسة صالحة حتى ${…} | profile | ديناميكي (template) | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3623 | تعذر قراءة بيانات الجلسة الحالية. | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3626 | يعرض التطبيق الجلسة الحالية فقط؛ واجهة Supabase المستخدمة لا تتيح تعداد جلسات الأجهزة الأخرى. | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3627 | جارٍ تسجيل الخروج... | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3627 | تسجيل الخروج من هذا الجهاز | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3628 | المصادقة الثنائية | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3629 | إدارة العامل الثاني غير مفعّلة هنا. يتطلب تشغيلها تحديث تدفق تسجيل الدخول للتحقق من مستوى المصادقة قبل فتح الحساب. | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3635 | خصوصية الحساب | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3636 | خاص — يتطلب متابعة مقبولة لعرض المحتوى | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3636 | عام — يمكن للجميع رؤية المحتوى العام | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3638 | خصوصية الحساب | profile | سمة JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3644 | إظهار المشاهدات | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3645 | أيقونة العين وعدد المشاهدات ظاهرة على منشوراتك للجميع | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3645 | أيقونة العين وعدد المشاهدات مخفيان عن الجميع | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3647 | إظهار المشاهدات | profile | سمة JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3652 | الحسابات المحظورة | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3656 | الحسابات المكتومة | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3656 | حسابات كتمت محادثاتها أو أُخفيت القصص عنها. | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3662 | إلغاء الحظر يعيد إمكانية التواصل وفق إعدادات الحساب. | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3662 | تظهر هنا الحسابات المكتومة في الرسائل أو المخفية عنها قصصك. | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3672 | جارٍ... | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3672 | إلغاء الحظر | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3672 | جارٍ... | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3672 | إلغاء الكتم | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3683 | الخطة الحالية | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3684 | مجاني | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3686 | الخطة المجانية | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3687 | لا يوجد اشتراك مدفوع نشط على هذا الحساب. | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3690 | الباقات والعروض المتاحة | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3696 | ترقية الاشتراك | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3697 | تجديد الاشتراك | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3699 | خيارات الترقية والتجديد غير متاحة قبل ربط مزوّد دفع آمن. | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3739 | تأكيد تسجيل الخروج | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3740 | هل تريد تسجيل الخروج من هذا الجهاز؟ ستحتاج إلى تسجيل الدخول مجدداً للعودة إلى حسابك. | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3742 | إلغاء | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3743 | جارٍ تسجيل الخروج... | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3743 | تسجيل الخروج | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3751 | رقم الدخول بالهاتف | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3755 | لا يُعرض الرقم من التخزين المحلي ولا يُخمَّن: الحالة تُقرأ من الخادم فقط. | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3757 | إغلاق | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3758 | إعادة المحاولة | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3764 | أدخل الرقم محلياً أو بالصيغة الدولية — الرمز الافتراضي | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3764 | للعراق. يُحفظ الرقم مباشرة كوسيلة دخول مع كلمة مرور الحساب: لا رمز SMS ولا OTP. | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3765 | رقم واحد لكل حساب، ولا يُقبل رقم مستخدم في حساب آخر. تغيير الرقم أو حذفه متاح لاحقاً دون رسالة. | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3767 | لا يمكن الدخول بالهاتف قبل تعيين كلمة مرور للحساب (حساب Google/Apple). عيّنها من «تعيين كلمة مرور احتياطية» ثم استخدم الرقم. | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3770 | رقم الهاتف | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3771 | ${…} 7XX XXX XXXX | profile | سمة JSX (ديناميكي) | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3774 | إلغاء | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3775 | جارٍ الحفظ... | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3775 | حفظ الرقم | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3780 | حذف الرقم | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3791 | تعطيل الحساب مؤقتاً | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3792 | هل أنت متأكد من تعطيل حسابك مؤقتاً؟ سيتم تسجيل خروجك، ويمكنك إعادة تفعيل الحساب بتسجيل الدخول مجدداً. | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3794 | إلغاء | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3795 | جارٍ التعطيل... | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3795 | تعطيل مؤقتاً | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3803 | حذف الحساب نهائياً | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3804 | سيؤدي هذا إلى حذف حسابك وبياناته ومحتواه وملفاته نهائياً. لا يمكن التراجع عن هذا الإجراء. | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3806 | اكتب «حذف» للتأكيد | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3810 | إلغاء | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3811 | حذف | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3811 | جارٍ الحذف... | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3811 | حذف نهائياً | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3877 | اختيار صورة غلاف جديدة | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3877 | إضافة صورة غلاف | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3883 | اسحب لضبط موضع الغلاف | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3900 | عرض قصص ${…} | profile | ديناميكي (template) | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3944 | تغيير الصورة الشخصية | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 3944 | إضافة صورة شخصية | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 4001 | جارٍ... | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 4001 | إلغاء الحظر | profile | literal عربي | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 4017 | إرسال رسالة | profile | سمة JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 4028 | المنشورات | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 4034 | متابع | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 4041 | المتابعون | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 4052 | معلومات الملف الشخصي | profile | سمة JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 4080 | الرقم التأسيسي | profile | سمة JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 4106 | أبرز القصص | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 4123 | هذا الحساب خاص | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 4125 | لا تُعرض المنشورات والريلز والقصص وأبرز القصص إلا للمتابعين الذين وافق صاحب الحساب على طلبهم. | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 4143 | إعادة المحاولة | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 4172 | إعادة المحاولة | profile | JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/ProfilePage.tsx | 4277 | اقتصاص الصورة الشخصية | profile | سمة JSX | الملف محوَّل — النص لم يُحوَّل |
| pages/QiPurchasesPage.tsx | 14 | → العودة إلى الملف الشخصي | payments | JSX | الملف غير محوَّل |
| pages/legal.tsx | 20 | سياسة الخصوصية | common | literal عربي | الملف غير محوَّل |
| pages/legal.tsx | 22 | يستخدم التطبيق بيانات الحساب والملف الشخصي والمحتوى الذي تنشئه لتقديم ميزات آني الاجتماعية، مثل المنشورات والرسائل والإشعارات. تُحفظ بيانات التطبيق المرتبطة بال | common | literal عربي | الملف غير محوَّل |
| pages/legal.tsx | 23 | لا تشارك كلمة مرورك مع الآخرين، وتجنّب نشر معلومات شخصية لا ترغب في إتاحتها. استخدم أدوات الخصوصية والإبلاغ داخل التطبيق عند الحاجة. | common | literal عربي | الملف غير محوَّل |
| pages/legal.tsx | 24 | الرسائل الخاصة بين المستخدمين ليست متاحة للمراجعة البشرية العادية أو للتصفح العام، ولا توجد قائمة محادثات خاصة يفتحها المشرفون، ولا يفتح الطعن وحده أي رسالة. عن | common | literal عربي | الملف غير محوَّل |
| pages/legal.tsx | 31 | شروط الخدمة | common | literal عربي | الملف غير محوَّل |
| pages/legal.tsx | 33 | باستخدام آني، توافق على احترام حقوق الآخرين وعدم نشر محتوى غير قانوني أو مضلل أو مسيء، وعدم محاولة تعطيل الخدمة أو الوصول غير المصرح به إلى الحسابات والبيانات. | common | literal عربي | الملف غير محوَّل |
| pages/legal.tsx | 34 | أنت مسؤول عن المحتوى الذي تنشره وعن حماية بيانات الدخول إلى حسابك. قد تتغير الميزات أو تتوقف مؤقتاً لأعمال الصيانة أو لأسباب أمنية. | common | literal عربي | الملف غير محوَّل |
| pages/legal.tsx | 44 | هذه معلومات عامة داخل التطبيق وليست استشارة قانونية. راجع الشروط المحدثة عند نشرها رسمياً. | common | literal عربي | الملف غير محوَّل |
| pages/legal.tsx | 77 | العودة | common | JSX | الملف غير محوَّل |
| utils/mediaCompressor.ts | 69 | حجم الملف يتجاوز الحد الأقصى المسموح (24 ميغابايت). اختر مقطعاً أقصر أو ملفاً أصغر. | common | literal عربي | الملف غير محوَّل |
| utils/mediaCompressor.ts | 76 | الفيديو لا يحتوي على مسار صوتي. | common | literal عربي | الملف غير محوَّل |
| utils/mediaCompressor.ts | 131 | }% توفير) في ${ | common | literal عربي | الملف غير محوَّل |
| utils/mediaCompressor.ts | 183 | أُلغيت العملية. | common | literal عربي | الملف غير محوَّل |

</details>

## 7. اختبار الحروف الكردية والخطوط

- الحروف المختبرة: ڤ گ چ پ ژ ڵ ڕ ێ ۆ ە.
- اختبار الوحدة يتحقق من وجودها داخل `ckb.json` ومن إدراجها في نص مع interpolation وأرقام.
- في `src/index.css` بديل خطوط للكردية وحدها عبر `html[lang="ckb"] body *`، فلا يمسّ العربية ولا الإنجليزية.
- اختبار المتصفح `tests/browser/i18n-ckb.spec.ts` يعمل على التطبيق الحقيقي ويتحقق من الاتجاه والتبديل.
