'use client';
import StudentAuthor from '@/components/staff/StudentAuthor';

import React, { useState, useEffect, useMemo } from 'react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { ChevronDown, MessageCircle, Send, Globe, Edit2, Trash2, MessageSquare, Pin, Check, Trash, Loader2, X, Eye, Plus, ChevronRight, FolderOpen, BookOpen, Search } from 'lucide-react';
import { usePosts, useDeletePost, useUpdatePost, useCreatePost } from '@/src/hooks/usePosts';
import { useCreateComment, useDeleteComment } from '@/src/hooks/useComments';
import { useSocialLinks, useCreateSocialLink, useUpdateSocialLink, useDeleteSocialLink } from '@/src/hooks/useSocialLinks';
import ModeratorPostComments from '@/src/components/admin/community/ModeratorPostComments';
import FormModal from '@/components/ui/FormModal';
import { useCourses } from '@/src/hooks/useCourses';
import { getApiErrorMessage } from '@/src/lib/api';
import { toast } from 'sonner';
import { useUniversities } from '@/src/hooks/useUniversities';
import { useCenters } from '@/src/hooks/useCenters';
import { useFaculties } from '@/src/hooks/useFaculties';
import { useDepartments } from '@/src/hooks/useDepartments';
import { CourseTreeSelect } from '@/src/components/admin/CourseTreeSelect';
import type { Post, SocialLink, CreatePostRequest, University, Faculty, Center, Department, Course } from '@/src/types';
import { useTx } from '@/src/lib/ui-text';
import { useAuthStore } from '@/src/stores/authStore';
import { can } from '@/src/lib/permissions';

type NodeType = 'university' | 'faculty' | 'center' | 'department' | 'course';

interface TreeNode {
  id: string;
  type: NodeType;
  name: string;
  data: University | Faculty | Center | Department | Course;
  children: TreeNode[];
  level: number;
  parentId?: string | null;
}

// Build simplified tree structure for courses (same logic as departments page)
function buildCourseTree(
  universities: University[] = [],
  faculties: Faculty[] = [],
  centers: Center[] = [],
  departments: Department[] = [],
  courses: Course[] = []
): TreeNode[] {
  const universityMap = new Map<string, TreeNode>();
  const facultyMap = new Map<string, TreeNode>();
  const centerMap = new Map<string, TreeNode>();
  const departmentMap = new Map<string, TreeNode>();
  const courseMap = new Map<string, TreeNode>();

  // Create university nodes
  universities.forEach((univ: any) => {
    if (!univ) return;
    const univNode: TreeNode = {
      id: `univ-${univ.id}`,
      type: 'university',
      name: univ.attributes?.name || univ.name || 'University',
      data: univ,
      children: [],
      level: 0,
    };
    universityMap.set(String(univ.id), univNode);
  });

  // Create faculty nodes
  faculties.forEach((faculty: any) => {
    if (!faculty) return;
    const facultyNode: TreeNode = {
      id: `faculty-${faculty.id}`,
      type: 'faculty',
      name: faculty.attributes?.name || faculty.name || 'Faculty',
      data: faculty,
      children: [],
      level: 0,
    };
    facultyMap.set(String(faculty.id), facultyNode);
  });

  // Create center nodes and process their childrens (departments or faculties)
  centers.forEach((center: any) => {
    if (!center) return;
    const centerNode: TreeNode = {
      id: `center-${center.id}`,
      type: 'center',
      name: center.attributes?.name || center.name || 'Center',
      data: center,
      children: [],
      level: 0,
    };

    centerMap.set(String(center.id), centerNode);

    // Process center's childrens (departments or faculties) if available
    if (center.childrens && Array.isArray(center.childrens)) {
      // First pass: create all faculty nodes and add to center
      center.childrens.forEach((child: any) => {
        const childType = child.type || "department";

        if (childType === "faculty") {
          const facultyNode: TreeNode = {
            id: `faculty-${child.id}`,
            type: "faculty",
            name: child.attributes?.name || child.name || "Faculty",
            data: {
              id: child.id,
              type: "faculty",
              attributes: child.attributes,
            } as Faculty,
            children: [],
            level: centerNode.level + 1,
            parentId: centerNode.id,
          };

          facultyMap.set(String(child.id), facultyNode);
          centerNode.children.push(facultyNode);
        }
      });

      // Second pass: create department nodes and assign to correct parent
      center.childrens.forEach((child: any) => {
        const childType = child.type || "department";

        if (childType !== "faculty") {
          const deptNode: TreeNode = {
            id: `dept-${child.id}`,
            type: "department",
            name: child.attributes?.name || child.name || "Department",
            data: {
              id: child.id,
              type: "department",
              attributes: child.attributes,
            } as Department,
            children: [],
            level: centerNode.level + 1,
            parentId: centerNode.id,
          };

          // Check if department has a faculty parent and nest it there
          const parentFacultyId = (child.attributes as any)?.parent?.data?.id;

          if (parentFacultyId && facultyMap.has(String(parentFacultyId))) {
            const parentFaculty = facultyMap.get(String(parentFacultyId))!;
            deptNode.level = parentFaculty.level + 1;
            deptNode.parentId = parentFaculty.id;
            parentFaculty.children.push(deptNode);
          } else {
            // No faculty parent, add to center
            centerNode.children.push(deptNode);
          }

          // Store with direct ID only
          departmentMap.set(String(child.id), deptNode);
        }
      });
    }
  });

  // Create department nodes (for departments not in center.childrens)
  departments.forEach((dept: any) => {
    if (!dept) return;
    // Skip if already created from center.childrens
    if (departmentMap.has(String(dept.id))) return;

    const deptNode: TreeNode = {
      id: `dept-${dept.id}`,
      type: 'department',
      name: dept.attributes?.name || dept.name || 'Department',
      data: dept,
      children: [],
      level: 0,
    };
    // Store with direct ID only
    departmentMap.set(String(dept.id), deptNode);
  });

  // Create course nodes
  courses.forEach((course: any) => {
    if (!course) return;
    const courseNode: TreeNode = {
      id: `course-${course.id}`,
      type: 'course',
      name: course.attributes?.title || course.title || 'Course',
      data: course,
      children: [],
      level: 0,
    };
    courseMap.set(String(course.id), courseNode);
  });

  // Build strict hierarchy: Universities -> Centers -> Faculties -> Departments -> Sub-departments -> Courses
  const rootNodes: TreeNode[] = [];

  // Add universities as root nodes (level 0)
  universityMap.forEach((univ) => {
    rootNodes.push(univ);
  });

  // Build center hierarchy under universities (level 1), with fallback to root
  centers.forEach((center: any) => {
    if (!center) return;
    const node = centerMap.get(String(center.id));
    if (!node) return;

    const parentId = center.attributes?.parent?.data?.id || center.parent?.data?.id || center.parent_id;

    if (parentId && universityMap.has(String(parentId))) {
      universityMap.get(String(parentId))!.children.push(node);
      node.level = 1;
    } else {
      node.level = 0;
      rootNodes.push(node);
    }
  });

  // Link faculties to universities (for faculties not in center.childrens)
  facultyMap.forEach((faculty) => {
    // Skip if already has a parent (from center.childrens)
    if (faculty.parentId) return;

    const parentId = (faculty.data as Faculty).attributes?.parent?.data?.id;
    if (parentId && universityMap.has(String(parentId))) {
      universityMap.get(String(parentId))!.children.push(faculty);
      faculty.level = 1;
    }
  });

  // Link departments to faculties or centers or other departments (for departments not in center.childrens)
  const processedDeptIds = new Set<string>();
  departmentMap.forEach((dept) => {
    // Skip if already processed (to handle duplicate keys in map)
    if (processedDeptIds.has(dept.id)) return;
    processedDeptIds.add(dept.id);

    // Skip if already has a parent (from center.childrens)
    if (dept.parentId) return;

    const parentId = (dept.data as Department).attributes?.parent?.data?.id;
    const centerId = (dept.data as Department).attributes?.center_id;

    // First check if parent is a faculty
    if (parentId && facultyMap.has(String(parentId))) {
      const parentNode = facultyMap.get(String(parentId))!;
      parentNode.children.push(dept);
      dept.level = parentNode.level + 1;
      dept.parentId = parentNode.id;
    }
    // Then check if parent is a center
    else if (centerId) {
      const centerNode = centerMap.get(String(centerId));
      if (centerNode) {
        centerNode.children.push(dept);
        dept.level = centerNode.level + 1;
        dept.parentId = centerNode.id;
      }
    }
    // Then check if parent is another department (sub-department)
    else if (parentId) {
      const parentDept = departmentMap.get(String(parentId));
      if (parentDept) {
        parentDept.children.push(dept);
        dept.level = parentDept.level + 1;
        dept.parentId = parentDept.id;
      }
    }
    else {
      // Department without a valid parent, add to root to ensure courses can appear under it
      dept.level = 1;
      rootNodes.push(dept);
    }
  });

  // Link courses to departments (same logic as departments page)
  courseMap.forEach((course) => {
    const deptId =
      (course.data as Course).attributes?.department?.data?.id ||
      (course.data as Course).attributes?.category?.data?.id;

    if (deptId && departmentMap.has(String(deptId))) {
      const dept = departmentMap.get(String(deptId))!;
      course.level = dept.level + 1;
      course.parentId = dept.id;
      dept.children.push(course);
    }
  });

  return rootNodes;
}

// Simplified Tree Item Component for course selection
interface CourseTreeItemProps {
  node: TreeNode;
  expanded: Set<string>;
  onToggle: (id: string) => void;
  onSelect: (node: TreeNode) => void;
  selectedCourseIds: string[];
}

function CourseTreeItem({ node, expanded, onToggle, onSelect, selectedCourseIds }: CourseTreeItemProps) {
  const isExpanded = expanded.has(node.id);
  const hasChildren = node.children.length > 0;
  const isSelected = node.type === 'course' && selectedCourseIds.includes(node.id.replace('course-', ''));

  const getNodeIcon = (type: NodeType) => {
    switch (type) {
      case 'university':
        return <FolderOpen className="w-4 h-4 text-blue-500" />;
      case 'faculty':
        return <FolderOpen className="w-4 h-4 text-purple-500" />;
      case 'center':
        return <FolderOpen className="w-4 h-4 text-green-500" />;
      case 'department':
        return <FolderOpen className="w-4 h-4 text-orange-500" />;
      case 'course':
        return <BookOpen className="w-4 h-4 text-indigo-500" />;
      default:
        return <FolderOpen className="w-4 h-4 text-gray-500" />;
    }
  };

  return (
    <div className="select-none">
      <div
        className={`flex items-center gap-2 py-2 px-3 rounded-lg cursor-pointer hover:bg-gray-100 transition-colors ${isSelected ? 'bg-indigo-50 text-indigo-700' : 'text-gray-700'
          }`}
        style={{
          paddingLeft: `${node.level * 32 + 20 + (node.type === 'faculty' ? 12 : 0)}px`,
        }}
        onClick={() => {
          if (node.type === 'course') {
            onSelect(node);
          } else {
            onToggle(node.id);
          }
        }}
      >
        {hasChildren ? (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onToggle(node.id);
            }}
            className="flex-shrink-0 w-5 h-5 flex items-center justify-center"
          >
            {isExpanded ? (
              <ChevronDown className="w-4 h-4 text-gray-400" />
            ) : (
              <ChevronRight className="w-4 h-4 text-gray-400" />
            )}
          </button>
        ) : (
          <div className="w-5" />
        )}
        {getNodeIcon(node.type)}
        <span className="text-sm">{node.name}</span>
      </div>

      {hasChildren && isExpanded && (
        <div>
          {node.children.map((child) => (
            <CourseTreeItem
              key={child.id}
              node={child}
              expanded={expanded}
              onToggle={onToggle}
              onSelect={onSelect}
              selectedCourseIds={selectedCourseIds}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function getTimeAgo(dateString: string, t: (key: string, params?: Record<string, string | number>) => string): string {
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return t('community.posts.timeAgo.justNow');
  if (diffMins < 60) return t('community.posts.timeAgo.minAgo', { minutes: diffMins });
  if (diffHours < 24) return t('community.posts.timeAgo.hourAgo', { hours: diffHours, plural: diffHours > 1 ? 's' : '' });
  if (diffDays < 7) return t('community.posts.timeAgo.dayAgo', { days: diffDays, plural: diffDays > 1 ? 's' : '' });
  return date.toLocaleDateString();
}

function getStatusColor(status: string): string {
  switch (status) {
    case 'published':
      return 'bg-[#DCFCE7] text-[#16A34A]';
    case 'draft':
    default:
      return 'bg-[#F1F5F9] text-[#64748B]';
  }
}

function getTypeColor(type: string): string {
  switch (type) {
    case 'question':
      return 'bg-[#DBEAFE] text-[#2563EB]';
    case 'summary':
      return 'bg-[#FEF3C7] text-[#D97706]';
    case 'post':
    default:
      return 'bg-[#E0E7FF] text-[#2137D6]';
  }
}

export default function CommunityModerationPage() {
  const tx = useTx();
  // Each action only for whoever may do it (supervisors: their community permissions).
  const permUser = useAuthStore((state) => state.user);
  const canEdit = can(permUser, 'community.edit');
  const canDelete = can(permUser, 'community.delete');
  const t = useTranslations();
  const { data: postsData, isLoading, error, refetch } = usePosts(null);
  const { mutate: deletePost, isLoading: isDeleting } = useDeletePost();
  const { mutate: updatePost, isLoading: isUpdating } = useUpdatePost();
  const { mutate: createPost, isLoading: isCreating } = useCreatePost();
  const { mutate: createComment, isLoading: isCreatingComment } = useCreateComment();
  const { mutate: deleteComment, isLoading: isDeletingComment } = useDeleteComment();

  const [expandedComments, setExpandedComments] = useState<Set<string>>(new Set());
  const [replyForms, setReplyForms] = useState<Record<string, string>>({});
  /** Per post: the comment just posted from its composer, so the list can show it. */
  const [postedCommentIds, setPostedCommentIds] = useState<Record<string, string>>({});

  const toggleComments = (postId: string) => {
    setExpandedComments(prev => {
      const newSet = new Set(prev);
      if (newSet.has(postId)) {
        newSet.delete(postId);
      } else {
        newSet.add(postId);
      }
      return newSet;
    });
  };

  const handlePostComment = async (postId: string) => {
    const reply = replyForms[postId];
    if (!reply?.trim()) return;
    try {
      const created = await createComment(parseInt(postId), { parent_id: parseInt(postId), content: reply });
      setReplyForms(prev => ({ ...prev, [postId]: '' }));
      await refetch();
      const createdId = (created as { id?: string | number } | null)?.id;
      if (createdId != null) setPostedCommentIds(prev => ({ ...prev, [postId]: String(createdId) }));
    } catch {
      await refetch();
    }
  };

  const handleDeleteComment = async (commentId: number) => {
    if (!canDelete) return;
    if (!confirm(t('community.confirmations.deleteComment'))) return;
    try {
      await deleteComment(commentId);
      await refetch();
    } catch {
      await refetch();
    }
  };

  // Social Links hooks
  const { data: socialLinks, isLoading: socialLinksLoading, refetch: refetchSocialLinks } = useSocialLinks(null);
  const { mutate: createSocialLink, isLoading: isCreatingSocial } = useCreateSocialLink();
  const { mutate: updateSocialLink, isLoading: isUpdatingSocial } = useUpdateSocialLink();
  const { mutate: deleteSocialLink, isLoading: isDeletingSocial } = useDeleteSocialLink();
  const { data: courses, isLoading: coursesLoading } = useCourses();

  // Hierarchical selection hooks
  const { data: universitiesData } = useUniversities();
  const { data: centersData } = useCenters();
  const { data: facultiesData } = useFaculties();
  const { data: departmentsData } = useDepartments();

  const universities = useMemo(() => universitiesData ?? [], [universitiesData]);
  const centers = useMemo(() => centersData ?? [], [centersData]);
  const faculties = useMemo(() => facultiesData ?? [], [facultiesData]);
  const departments = useMemo(() => departmentsData ?? [], [departmentsData]);

  const [isSocialModalOpen, setIsSocialModalOpen] = useState(false);
  const [editingSocialLink, setEditingSocialLink] = useState<SocialLink | null>(null);
  const [socialSearchQuery, setSocialSearchQuery] = useState('');
  const [socialForm, setSocialForm] = useState({
    course_ids: [] as string[],
    icon: null as File | null,
    iconPreview: '',
    link: '',
    title: '',
    subtitle: '',
    color: '',
    status: true as boolean,
    is_paid: false as boolean
  });

  // Tree selection state
  const [courseTreeExpanded, setCourseTreeExpanded] = useState<Set<string>>(new Set());
  const [socialTreeSearch, setSocialTreeSearch] = useState('');

  // Build course tree
  const courseTree = useMemo(() => {
    return buildCourseTree(universities, faculties, centers, departments, courses || []);
  }, [universities, faculties, centers, departments, courses]);

  // Filtered tree for social link modal search
  const filteredSocialTree = useMemo(() => {
    if (!socialTreeSearch.trim()) return courseTree;
    const query = socialTreeSearch.toLowerCase();
    const filterNodes = (nodes: TreeNode[]): TreeNode[] => {
      const result: TreeNode[] = [];
      for (const node of nodes) {
        const nameMatches = node.name.toLowerCase().includes(query);
        const filteredChildren = filterNodes(node.children);
        if (nameMatches || filteredChildren.length > 0) {
          result.push({ ...node, children: filteredChildren });
        }
      }
      return result;
    };
    return filterNodes(courseTree);
  }, [courseTree, socialTreeSearch]);

  // When searching, auto-expand all visible parent nodes
  const displaySocialExpanded = useMemo(() => {
    if (!socialTreeSearch.trim()) return courseTreeExpanded;
    const allIds = new Set<string>();
    const collectIds = (nodes: TreeNode[]) => {
      nodes.forEach(node => {
        if (node.children.length > 0) { allIds.add(node.id); collectIds(node.children); }
      });
    };
    collectIds(filteredSocialTree);
    return allIds;
  }, [socialTreeSearch, courseTreeExpanded, filteredSocialTree]);

  // Handle tree node toggle
  const handleCourseTreeToggle = (nodeId: string) => {
    setCourseTreeExpanded((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(nodeId)) {
        newSet.delete(nodeId);
      } else {
        newSet.add(nodeId);
      }
      return newSet;
    });
  };

  // Handle tree node selection (toggle for multiple selection)
  const handleCourseTreeSelect = (node: TreeNode) => {
    if (node.type === 'course') {
      const courseId = node.id.replace('course-', '');
      const currentIds = socialForm.course_ids || [];
      if (currentIds.includes(courseId)) {
        setSocialForm({ ...socialForm, course_ids: currentIds.filter(id => id !== courseId) });
      } else {
        setSocialForm({ ...socialForm, course_ids: [...currentIds, courseId] });
      }
    }
  };
  const [posts, setPosts] = useState<Post[]>([]);
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('post');
    if (id && /^\d+$/.test(id) && posts.some(post => String(post.id) === id)) {
      setExpandedComments(previous => new Set(previous).add(id));
      requestAnimationFrame(() => document.getElementById(`post-${id}`)?.scrollIntoView({ block: 'center' }));
    }
  }, [posts]);

  // Filter social links by search query
  const filteredSocialLinks = useMemo(() => {
    if (!socialLinks) return [];
    if (!socialSearchQuery.trim()) return socialLinks;
    const query = socialSearchQuery.toLowerCase().trim();
    return socialLinks.filter((link) => {
      const title = link.attributes.title?.toLowerCase() || '';
      const subtitle = link.attributes.subtitle?.toLowerCase() || '';
      const url = link.attributes.link?.toLowerCase() || '';
      const coursesMatch = link.attributes.courses?.some((c: { id: string; attributes?: { title?: string } }) =>
        (c.attributes?.title as string | undefined)?.toLowerCase().includes(query)
      );
      return title.includes(query) || subtitle.includes(query) || url.includes(query) || coursesMatch;
    });
  }, [socialLinks, socialSearchQuery]);
  const [editingPost, setEditingPost] = useState<Post | null>(null);

  // Create Post Modal State
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [createForm, setCreateForm] = useState({
    title: '',
    content: '',
    type: 'post' as 'post' | 'question' | 'summary',
    status: 'published' as 'draft' | 'published',
    image: null as File | null,
    imagePreview: '' as string,
    course_ids: [] as string[]
  });

  useEffect(() => {
    if (postsData) {
      setPosts(postsData.filter(p => !p.attributes.parent_id));
    }
  }, [postsData]);

  const filteredPosts = posts;

  const handleDelete = async (postId: string) => {
    if (!confirm(t('community.confirmations.deletePost'))) return;

    try {
      setPosts(prev => prev.filter(p => p.id !== postId));
      await deletePost(parseInt(postId));
      await refetch();
      alert(t('community.notifications.postDeleted'));
    } catch {
      await refetch();
    }
  };

  const handlePublish = async (post: Post) => {
    if (!confirm(t('community.confirmations.publishPost', { title: post.attributes.title }))) return;

    try {
      await updatePost(parseInt(post.id), { status: 'published' });
      await refetch();
      alert(t('community.notifications.postPublished'));
    } catch {
      await refetch();
    }
  };

  const handleUnpublish = async (post: Post) => {
    if (!confirm(t('community.confirmations.unpublishPost', { title: post.attributes.title }))) return;

    try {
      await updatePost(parseInt(post.id), { status: 'draft' });
      await refetch();
      alert(t('community.notifications.postUnpublished'));
    } catch {
      await refetch();
    }
  };

  const handleCreatePost = async () => {
    if (!createForm.title.trim()) {
      alert(t('community.createPost.titleRequired'));
      return;
    }
    if (!createForm.content.trim()) {
      alert(t('community.createPost.contentRequired'));
      return;
    }

    try {
      if (editingPost) {
        await updatePost(parseInt(editingPost.id), {
          title: createForm.title,
          content: createForm.content,
          type: createForm.type,
          status: createForm.status,
          image: createForm.image || undefined,
          course_ids: createForm.course_ids.length > 0 ? createForm.course_ids.map(id => parseInt(id)) : undefined
        });
        alert(t('community.notifications.postUpdated'));
      } else {
        await createPost({
          title: createForm.title,
          content: createForm.content,
          type: createForm.type,
          status: createForm.status,
          image: createForm.image || undefined,
          course_ids: createForm.course_ids.length > 0 ? createForm.course_ids.map(id => parseInt(id)) : undefined
        });
        alert(t('community.notifications.postCreated'));
      }
      cancelEdit();
      await refetch();
    } catch {
      alert(editingPost ? 'Failed to update post' : t('community.notifications.postCreateFailed'));
    }
  };

  // Helper to find all parent node IDs for selected courses
  const findParentIdsForCourses = (nodes: TreeNode[], selectedIds: string[]): Set<string> => {
    const parentIds = new Set<string>();
    const selectedCourseIds = new Set(selectedIds.map(id => `course-${id}`));

    const traverse = (node: TreeNode, path: string[]) => {
      const currentPath = [...path, node.id];

      // If this node is a selected course, add all parents to the set
      if (selectedCourseIds.has(node.id)) {
        path.forEach(parentId => parentIds.add(parentId));
      }

      // Recursively check children
      node.children.forEach(child => traverse(child, currentPath));
    };

    nodes.forEach(node => traverse(node, []));
    return parentIds;
  };

  // Social Link Handlers
  const openSocialModal = (link?: SocialLink) => {
    if (link) {
      setEditingSocialLink(link);
      const selectedIds = link.attributes.courses?.map((c: { id: string }) => String(c.id)) || [];
      setSocialForm({
        course_ids: selectedIds,
        icon: null,
        iconPreview: link.attributes.icon || '',
        link: link.attributes.link || '',
        title: link.attributes.title || '',
        subtitle: link.attributes.subtitle || '',
        color: link.attributes.color || '',
        status: link.attributes.status,
        is_paid: link.attributes.is_paid || false
      });
      // Expand tree to show selected courses
      const parentIds = findParentIdsForCourses(courseTree, selectedIds);
      setCourseTreeExpanded(parentIds);
    } else {
      setEditingSocialLink(null);
      setSocialForm({
        course_ids: [],
        icon: null,
        iconPreview: '',
        link: '',
        title: '',
        subtitle: '',
        color: '',
        status: true,
        is_paid: true
      });
      setCourseTreeExpanded(new Set());
    }
    setIsSocialModalOpen(true);
  };

  const closeSocialModal = () => {
    setIsSocialModalOpen(false);
    setEditingSocialLink(null);
    setSocialForm({
      course_ids: [],
      icon: null,
      iconPreview: '',
      link: '',
      title: '',
      subtitle: '',
      color: '',
      status: true,
      is_paid: true
    });
    setSocialTreeSearch('');
  };

  const handleSaveSocialLink = async () => {
    try {
      const data: Record<string, unknown> = {
        course_ids: socialForm.course_ids.map(id => parseInt(id)),
        link: socialForm.link,
        title: socialForm.title,
        subtitle: socialForm.subtitle,
        color: socialForm.color,
        status: socialForm.status,
        is_paid: socialForm.is_paid
      };

      if (socialForm.icon) {
        data.icon = socialForm.icon;
      }

      if (editingSocialLink) {
        await updateSocialLink(parseInt(editingSocialLink.id), data);
        toast.success(t('community.notifications.socialLinkUpdated'));
      } else {
        await createSocialLink(data as { course_ids: number[]; link: string; title: string; subtitle: string; color: string; status: boolean; is_paid?: boolean; icon?: File | null });
        toast.success(t('community.notifications.socialLinkCreated'));
      }
      await refetchSocialLinks();
      closeSocialModal();
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'Failed to save social link'));
      await refetchSocialLinks();
    }
  };

  const handleDeleteSocialLink = async (id: string) => {
    if (!confirm(t('community.confirmations.deleteSocialLink'))) return;
    try {
      await deleteSocialLink(parseInt(id));
      await refetchSocialLinks();
      toast.success(t('community.notifications.socialLinkDeleted'));
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'Failed to delete social link'));
      await refetchSocialLinks();
    }
  };

  const startEdit = (post: Post) => {
    setEditingPost(post);
    // Prefer the full `courses` objects returned by the API, fall back to course_ids / course_id
    const courseIds: string[] =
      post.attributes.courses && post.attributes.courses.length > 0
        ? post.attributes.courses.map((c) => String(c.id))
        : post.attributes.course_ids
          ? post.attributes.course_ids.map((id: number) => String(id))
          : post.attributes.course_id
            ? [String(post.attributes.course_id)]
            : [];
    setCreateForm({
      title: post.attributes.title,
      content: post.attributes.content,
      type: post.attributes.type as 'post' | 'question' | 'summary',
      status: post.attributes.status as 'draft' | 'published',
      image: null,
      imagePreview: post.attributes.image_url || post.attributes.image || '',
      course_ids: courseIds
    });
    setIsCreateModalOpen(true);
  };

  const cancelEdit = () => {
    setEditingPost(null);
    setCreateForm({
      title: '',
      content: '',
      type: 'post',
      status: 'published',
      image: null,
      imagePreview: '',
      course_ids: []
    });
    setIsCreateModalOpen(false);
  };
  return (
    <div className="flex flex-col gap-8 pb-12">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[#1E293B]">{t('community.pageTitle')}</h1>
          <p className="text-sm text-[#64748B] mt-0.5">{t('community.pageDescription')}</p>
        </div>
      </div>

      {/* Community Links Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-4 gap-4">
        <h2 className="text-lg font-bold text-[#1E293B]">{t('community.socialLinks.title')}</h2>
        <div className="flex items-center gap-3 flex-1 sm:flex-initial sm:justify-end">
          <div className="relative flex-1 sm:w-64">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#94A3B8] pointer-events-none rtl:left-auto rtl:right-3.5" />
            <input
              type="text"
              placeholder={t('community.socialLinks.searchPlaceholder')}
              value={socialSearchQuery}
              onChange={(e) => setSocialSearchQuery(e.target.value)}
              className="w-full pl-10 pr-9 py-2 bg-white border border-[#E2E8F0] rounded-xl text-sm text-[#1E293B] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#2137D6] transition-all rtl:pl-9 rtl:pr-10"
            />
            {socialSearchQuery && (
              <button
                type="button"
                onClick={() => setSocialSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#94A3B8] hover:text-[#475569] p-0.5 rtl:right-auto rtl:left-3"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <button
            onClick={() => openSocialModal()}
            className="flex items-center gap-2 px-4 py-2 bg-[#2137D6] hover:bg-[#1a2bb3] text-white rounded-xl text-sm font-bold transition-all shrink-0"
          >
            <Plus className="w-4 h-4" />
            {t('community.socialLinks.addLink')}
          </button>
        </div>
      </div>

      {/* Community Links */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {socialLinksLoading && (
          <div className="flex items-center justify-center py-8 col-span-3">
            <Loader2 className="w-6 h-6 animate-spin text-[#2137D6]" />
          </div>
        )}

        {!socialLinksLoading && filteredSocialLinks?.map((link) => (
          <div key={link.id} className="bg-white rounded-2xl border border-[#E2E8F0] p-6 flex flex-col shadow-sm">
            <div className="flex justify-between items-start mb-6">
              <div className="relative w-10 h-10 rounded-full flex items-center justify-center overflow-hidden" style={{ backgroundColor: link.attributes.color || '#E2E8F0' }}>
                <Globe className="w-5 h-5 text-white" />
                {link.attributes.icon ? (
                  <img
                    src={link.attributes.icon}
                    alt={link.attributes.title}
                    className="absolute inset-0 w-full h-full object-cover"
                    onError={(event) => {
                      event.currentTarget.style.display = 'none';
                    }}
                  />
                ) : null}
              </div>
              <span className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold tracking-wide uppercase ${link.attributes.status
                ? 'bg-[#DCFCE7] text-[#16A34A]'
                : 'bg-[#F1F5F9] text-[#64748B]'
                }`}>
                {link.attributes.status ? t('community.socialLinks.status.active') : t('community.socialLinks.status.inactive')}
              </span>
            </div>

            <h3 className="text-[15px] font-bold text-[#475569] mb-1">{link.attributes.title}</h3>
            <p className="text-[13px] text-[#94A3B8] mb-2">{link.attributes.subtitle}</p>

            {/* Display selected courses */}
            {link.attributes.courses && link.attributes.courses.length > 0 && (
              <div className="mb-3">
                <p className="text-[11px] text-[#94A3B8] mb-1 font-semibold">Courses:</p>
                <div className="flex flex-wrap gap-1">
                  {link.attributes.courses.map((course) => (
                    <span key={course.id} className="px-2 py-0.5 bg-[#EEF2FF] text-[#2137D6] rounded text-[10px] font-medium">
                      {(course.attributes?.title as string) || `Course ${course.id}`}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-auto pt-4 border-t border-[#F1F5F9] flex items-center gap-4">
              {canEdit && <button
                onClick={() => openSocialModal(link)}
                className="text-[#94A3B8] hover:text-[#475569] transition-colors"
              >
                <Edit2 className="w-[18px] h-[18px]" />
              </button>}
              {canDelete && <button
                onClick={() => handleDeleteSocialLink(link.id)}
                className="text-[#94A3B8] hover:text-[#EF4444] transition-colors"
              >
                <Trash2 className="w-[18px] h-[18px]" />
              </button>}
            </div>
          </div>
        ))}

        {!socialLinksLoading && (!filteredSocialLinks || filteredSocialLinks.length === 0) && (
          <div className="text-center py-8 text-[#64748B] col-span-3">
            {socialSearchQuery.trim()
              ? t('community.socialLinks.noSearchResults')
              : t('community.socialLinks.noLinks')}
          </div>
        )}
      </div>

      {/* Posts Header */}
      <div className="flex items-center justify-between mb-4 gap-4">
        <h2 className="text-lg font-bold text-[#1E293B]">{t('community.posts.title')}</h2>
        <button
          onClick={() => setIsCreateModalOpen(true)}
          className="flex items-center gap-2 px-4 py-2 bg-[#2137D6] hover:bg-[#1a2bb3] text-white rounded-xl text-sm font-bold transition-all"
        >
          <Plus className="w-4 h-4" />
          {t('community.posts.createPost')}
        </button>
      </div>

      {/* Posts List */}
      <div className="flex flex-col gap-5 mt-2">
        {/* Spinner on the first load only, so a refresh does not push the posts down. */}
        {isLoading && !postsData && (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="w-8 h-8 animate-spin text-[#2137D6]" />
          </div>
        )}

        {!isLoading && filteredPosts.length === 0 && (
          <div className="text-center py-12 text-[#64748B]">
            {t('community.posts.noPosts')}
          </div>
        )}

        {filteredPosts.map((post) => {
          const user = post.attributes.user?.data.attributes;
          const userInitial = user?.first_name?.[0] || user?.full_name?.[0] || '?';
          const userName = user?.full_name || user?.first_name || t('community.posts.unknownUser');
          const userRole = user?.role || 'student';

          return (
            <div id={`post-${post.id}`} key={post.id} className="bg-white rounded-2xl border border-[#E2E8F0] p-6 shadow-sm">
              <div className="flex items-start justify-between">
                <div className="flex items-start gap-4 flex-1">
                  <div className="w-10 h-10 rounded-full bg-[#F1F5F9] text-[#64748B] flex items-center justify-center font-bold text-[15px] shrink-0">
                    {userInitial}
                  </div>

                  <div className="flex flex-col flex-1">
                    <div className="flex items-center gap-3 flex-wrap">
                      <StudentAuthor author={user} fallback={userName} nameClassName="text-[15px] font-bold text-[#1E293B]" />
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider ${userRole.toLowerCase() === 'admin' ? 'bg-purple-100 text-purple-700 border border-purple-200' :
                        userRole.toLowerCase() === 'doctor' ? 'bg-blue-100 text-blue-700 border border-blue-200' :
                          'bg-slate-100 text-slate-700 border border-slate-200'
                        }`}>
                        {userRole}
                      </span>
                      <span className="text-xs font-semibold text-[#94A3B8]">
                        {getTimeAgo(post.attributes.created_at || '', t)}
                      </span>
                      <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold tracking-wide ${getStatusColor(post.attributes.status)}`}>
                        {t(`community.posts.status.${post.attributes.status}`)}
                      </span>
                      <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold tracking-wide ${getTypeColor(post.attributes.type)}`}>
                        {t(`community.posts.type.${post.attributes.type}`)}
                      </span>
                      {post.attributes.tags.map(tag => (
                        <span key={tag} className="px-2 py-0.5 bg-[#F1F5F9] text-[#64748B] rounded text-[10px]">
                          #{tag}
                        </span>
                      ))}
                    </div>

                    <>
                      <h3 className="block mt-3 text-[15px] font-medium text-[#1E293B]">
                        {post.attributes.title}
                      </h3>
                      <p className="mt-2 text-sm text-[#64748B]">{post.attributes.content}</p>
                      {(post.attributes.image || post.attributes.image_url) && (
                        <div className="mt-3">
                          <img
                            src={post.attributes.image_url || post.attributes.image || ''}
                            alt={post.attributes.title}
                            className="w-full max-h-96 object-cover rounded-xl"
                          />
                        </div>
                      )}
                    </>

                    <div className="flex items-center gap-6 mt-5">
                      <button
                        onClick={() => toggleComments(post.id)}
                        className="flex items-center gap-2 text-[#64748B] hover:text-[#1E293B] transition-colors"
                      >
                        <MessageSquare className="w-[18px] h-[18px]" />
                        <span className="text-[13px] font-semibold">{post.attributes.comments_count || 0} {expandedComments.has(post.id) ? t('community.posts.actions.hideComments') : t('community.posts.actions.showComments')}</span>
                      </button>
                      <span className="flex items-center gap-1 text-[13px] text-[#64748B]">
                        {post.attributes.reactions_count} {t('community.posts.reactions')}
                      </span>
                      {post.attributes.user_reaction && (
                        <span className="text-[13px] text-[#2137D6]">
                          {t('community.posts.you')}{post.attributes.user_reaction}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3 ml-6 pt-1">
                  <>
                    {canEdit && <button
                      onClick={() => startEdit(post)}
                      className="flex items-center gap-1.5 px-4 py-2 border border-[#E2E8F0] text-[#475569] hover:bg-[#F8FAFC] rounded-xl text-sm font-bold transition-all"
                    >
                      <Edit2 className="w-4 h-4" />
                      {t('community.posts.actions.edit')}
                    </button>}
                    {!canEdit ? null : post.attributes.status === 'draft' ? (
                      <button
                        onClick={() => handlePublish(post)}
                        className="flex items-center gap-1.5 px-4 py-2 border border-[#E2E8F0] text-[#1E293B] hover:bg-[#F8FAFC] rounded-xl text-sm font-bold transition-all"
                      >
                        <Check className="w-4 h-4" />
                        {t('community.posts.actions.publish')}
                      </button>
                    ) : (
                      <button
                        onClick={() => handleUnpublish(post)}
                        className="flex items-center gap-1.5 px-4 py-2 border border-[#E2E8F0] text-[#64748B] hover:bg-[#F8FAFC] rounded-xl text-sm font-bold transition-all"
                      >
                        <X className="w-4 h-4" />
                        {t('community.posts.actions.unpublish')}
                      </button>
                    )}
                    {canDelete && <button
                      onClick={() => handleDelete(post.id)}
                      disabled={isDeleting}
                      className="flex items-center gap-1.5 px-4 py-2 bg-[#E11D48] hover:bg-[#BE123C] text-white rounded-xl text-sm font-bold transition-all shadow-sm shadow-rose-200 disabled:opacity-50"
                    >
                      <Trash className="w-4 h-4" />
                      {t('community.posts.actions.delete')}
                    </button>}
                  </>
                </div>
              </div>

              <ModeratorPostComments
                postId={post.id}
                commentsCount={post.attributes.comments_count || 0}
                expanded={expandedComments.has(post.id)}
                onToggleExpanded={() => toggleComments(post.id)}
                onRefresh={() => { void refetch(); }}
                revealCommentId={postedCommentIds[post.id] ?? null}
              />
              {expandedComments.has(post.id) && (
                <div className="mt-4 flex flex-col gap-4">

                  <div className="mt-2 flex items-start gap-3">
                    <textarea
                      rows={2}
                      placeholder={t('community.postDetails.replyPlaceholder')}
                      className="flex-1 px-3 py-2 bg-white border border-[#E2E8F0] rounded-xl text-[13px] focus:outline-none focus:ring-2 focus:ring-[#2137D6] focus:ring-opacity-10 transition-all placeholder:text-[#94A3B8] resize-none"
                      value={replyForms[post.id] || ''}
                      onChange={(e) => setReplyForms(prev => ({ ...prev, [post.id]: e.target.value }))}
                    />
                    <button
                      onClick={() => handlePostComment(post.id)}
                      disabled={!(replyForms[post.id]?.trim()) || isCreatingComment}
                      className="px-4 py-2 bg-[#2137D6] hover:bg-[#1a2bb3] text-white rounded-xl text-xs font-bold transition-all shadow-sm shadow-blue-200 disabled:opacity-50 mt-1"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Social Link Modal */}
      {isSocialModalOpen && (
        <FormModal
          title={editingSocialLink ? t('community.socialLinks.modal.edit') : t('community.socialLinks.modal.add')}
          onClose={closeSocialModal}
          closeLabel={t('community.socialLinks.modal.cancel')}
          footer={(
            <div className="flex gap-3">
              <button
                onClick={handleSaveSocialLink}
                disabled={isCreatingSocial || isUpdatingSocial}
                className="flex-1 px-4 py-2 bg-[#2137D6] hover:bg-[#1a2bb3] disabled:bg-[#94A3B8] text-white rounded-xl text-sm font-bold transition-all flex items-center justify-center gap-2"
              >
                {(isCreatingSocial || isUpdatingSocial) && <Loader2 className="w-4 h-4 animate-spin" />}
                {editingSocialLink ? t('community.socialLinks.modal.update') : t('community.socialLinks.modal.create')}
              </button>
              <button
                onClick={closeSocialModal}
                disabled={isCreatingSocial || isUpdatingSocial}
                className="flex-1 px-4 py-2 border border-[#E2E8F0] text-[#64748B] hover:bg-[#F8FAFC] disabled:opacity-50 rounded-xl text-sm font-bold transition-all"
              >
                {t('community.socialLinks.modal.cancel')}
              </button>
            </div>
          )}
        >
            <div className="flex flex-col gap-4">
              <div>
                <label className="block text-sm font-semibold text-[#475569] mb-1">{t('community.socialLinks.modal.course')}</label>
                <div className="border border-[#E2E8F0] rounded-xl overflow-hidden">
                  <div className="flex items-center gap-2 px-3 py-2 border-b border-[#E2E8F0] bg-[#F8FAFC]">
                    <Search className="w-4 h-4 text-[#94A3B8] flex-shrink-0" />
                    <input
                      type="text"
                      placeholder={tx("Search courses...")}
                      value={socialTreeSearch}
                      onChange={(e) => setSocialTreeSearch(e.target.value)}
                      className="w-full bg-transparent text-sm text-[#1E293B] focus:outline-none placeholder:text-[#94A3B8]"
                    />
                    {socialTreeSearch && (
                      <button type="button" onClick={() => setSocialTreeSearch('')} className="text-[#94A3B8] hover:text-[#475569]">
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="max-h-44 overflow-y-auto">
                    {filteredSocialTree.length === 0 ? (
                      <div className="p-4 text-center text-sm text-gray-500">
                        {socialTreeSearch ? 'No matching courses' : 'Loading courses...'}
                      </div>
                    ) : (
                      <div className="py-2">
                        {filteredSocialTree.map((node) => (
                          <CourseTreeItem
                            key={node.id}
                            node={node}
                            expanded={displaySocialExpanded}
                            onToggle={handleCourseTreeToggle}
                            onSelect={handleCourseTreeSelect}
                            selectedCourseIds={socialForm.course_ids || []}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#475569] mb-1">{t('community.socialLinks.modal.icon')}</label>
                <div className="flex items-center gap-3">
                  {socialForm.iconPreview && (
                    <img src={socialForm.iconPreview} alt="Preview" className="w-10 h-10 rounded-full object-cover" />
                  )}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const file = e.target.files?.[0] || null;
                      if (file) {
                        const reader = new FileReader();
                        reader.onloadend = () => {
                          setSocialForm({
                            ...socialForm,
                            icon: file,
                            iconPreview: reader.result as string
                          });
                        };
                        reader.readAsDataURL(file);
                      }
                    }}
                    className="text-sm text-[#475569] file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-sm file:font-bold file:bg-[#EEF2FF] file:text-[#2137D6] hover:file:bg-[#DBEAFE]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#475569] mb-1">{t('community.socialLinks.modal.linkUrl')}</label>
                <input
                  type="url"
                  value={socialForm.link}
                  onChange={(e) => setSocialForm({ ...socialForm, link: e.target.value })}
                  className="w-full px-4 py-2 border border-[#E2E8F0] rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#2137D6]"
                  placeholder="https://..."
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#475569] mb-1">{t('community.socialLinks.modal.title')}</label>
                <input
                  type="text"
                  value={socialForm.title}
                  onChange={(e) => setSocialForm({ ...socialForm, title: e.target.value })}
                  className="w-full px-4 py-2 border border-[#E2E8F0] rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#2137D6]"
                  placeholder={t('community.socialLinks.modal.linkTitlePlaceholder')}
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#475569] mb-1">{t('community.socialLinks.modal.subtitle')}</label>
                <input
                  type="text"
                  value={socialForm.subtitle}
                  onChange={(e) => setSocialForm({ ...socialForm, subtitle: e.target.value })}
                  className="w-full px-4 py-2 border border-[#E2E8F0] rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#2137D6]"
                  placeholder={t('community.socialLinks.modal.linkSubtitlePlaceholder')}
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#475569] mb-1">{t('community.socialLinks.modal.color')}</label>
                <div className="flex items-center gap-3">
                  <input
                    type="color"
                    value={socialForm.color || '#16A34A'}
                    onChange={(e) => setSocialForm({ ...socialForm, color: e.target.value })}
                    className="w-12 h-10 p-1 border border-[#E2E8F0] rounded-xl cursor-pointer"
                  />
                  <input
                    type="text"
                    value={socialForm.color}
                    onChange={(e) => setSocialForm({ ...socialForm, color: e.target.value })}
                    className="flex-1 px-4 py-2 border border-[#E2E8F0] rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#2137D6]"
                    placeholder={t('community.socialLinks.modal.color')}
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#475569] mb-1">{t('community.socialLinks.modal.status')}</label>
                <select
                  value={socialForm.status ? 'true' : 'false'}
                  onChange={(e) => setSocialForm({ ...socialForm, status: e.target.value === 'true' })}
                  className="w-full px-4 py-2 border border-[#E2E8F0] rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#2137D6]"
                >
                  <option value="true">{t('community.socialLinks.status.active')}</option>
                  <option value="false">{t('community.socialLinks.status.inactive')}</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#475569] mb-1">{t('community.socialLinks.modal.isPaid')}</label>
                <select
                  value={socialForm.is_paid ? 'true' : 'false'}
                  onChange={(e) => setSocialForm({ ...socialForm, is_paid: e.target.value === 'true' })}
                  className="w-full px-4 py-2 border border-[#E2E8F0] rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#2137D6]"
                >
                  <option value="true">{t('community.socialLinks.modal.isPaid')}</option>
                  <option value="false">{tx("Free")}</option>
                </select>
              </div>
            </div>
        </FormModal>
      )}

      {/* Create Post Modal */}
      {isCreateModalOpen && (
        <FormModal
          title={editingPost ? t('community.posts.actions.edit') : t('community.createPost.title')}
          onClose={cancelEdit}
          closeLabel={t('community.createPost.cancel')}
          widthClassName="max-w-2xl"
          footer={(
            <div className="flex gap-3">
              <button
                onClick={handleCreatePost}
                disabled={isCreating || isUpdating}
                className="flex-1 px-4 py-2 bg-[#2137D6] hover:bg-[#1a2bb3] text-white rounded-xl text-sm font-bold transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {(isCreating || isUpdating) && <Loader2 className="w-4 h-4 animate-spin" />}
                {editingPost ? t('community.posts.actions.edit') : t('community.createPost.submit')}
              </button>
              <button
                onClick={cancelEdit}
                className="flex-1 px-4 py-2 border border-[#E2E8F0] text-[#64748B] hover:bg-[#F8FAFC] rounded-xl text-sm font-bold transition-all"
              >
                {t('community.createPost.cancel')}
              </button>
            </div>
          )}
        >
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-semibold text-[#475569] mb-1">
                  {t('community.createPost.titleLabel')}
                </label>
                <input
                  type="text"
                  value={createForm.title}
                  onChange={(e) => setCreateForm({ ...createForm, title: e.target.value })}
                  className="w-full px-4 py-2 border border-[#E2E8F0] rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#2137D6]"
                  placeholder={t('community.createPost.titlePlaceholder')}
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#475569] mb-1">
                  {t('community.createPost.contentLabel')}
                </label>
                <textarea
                  value={createForm.content}
                  onChange={(e) => setCreateForm({ ...createForm, content: e.target.value })}
                  rows={5}
                  className="w-full px-4 py-2 border border-[#E2E8F0] rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#2137D6] resize-none"
                  placeholder={t('community.createPost.contentPlaceholder')}
                />
              </div>

              <CourseTreeSelect
                value={createForm.course_ids}
                multiple={true}
                onMultiChange={(val) => setCreateForm({ ...createForm, course_ids: val })}
                label={t('community.createPost.courseLabel')}
              />
              <div>
                <label className="block text-sm font-semibold text-[#475569] mb-1">
                  {t('community.createPost.typeLabel')}
                </label>
                <select
                  value={createForm.type}
                  onChange={(e) => setCreateForm({ ...createForm, type: e.target.value as 'post' | 'question' | 'summary' })}
                  className="w-full px-4 py-2 border border-[#E2E8F0] rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#2137D6]"
                >
                  <option value="post">{t('community.postTypes.post')}</option>
                  <option value="question">{t('community.postTypes.question')}</option>
                  <option value="summary">{t('community.postTypes.summary')}</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#475569] mb-1">
                  {t('community.createPost.statusLabel')}
                </label>
                <select
                  value={createForm.status}
                  onChange={(e) => setCreateForm({ ...createForm, status: e.target.value as 'draft' | 'published' })}
                  className="w-full px-4 py-2 border border-[#E2E8F0] rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#2137D6]"
                >
                  <option value="draft">{t('community.statuses.draft')}</option>
                  <option value="published">{t('community.statuses.published')}</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#475569] mb-1">
                  {t('community.createPost.imageLabel')}
                </label>
                {createForm.imagePreview && (
                  <div className="mb-3">
                    <img src={createForm.imagePreview} alt="Preview" className="max-h-40 rounded-lg object-cover" />
                  </div>
                )}
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const file = e.target.files?.[0] || null;
                    if (file) {
                      const reader = new FileReader();
                      reader.onloadend = () => {
                        setCreateForm({ ...createForm, image: file, imagePreview: reader.result as string });
                      };
                      reader.readAsDataURL(file);
                    } else {
                      setCreateForm({ ...createForm, image: null, imagePreview: editingPost ? (editingPost.attributes.image_url || editingPost.attributes.image || '') : '' });
                    }
                  }}
                  className="w-full text-sm text-[#475569] file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-sm file:font-bold file:bg-[#EEF2FF] file:text-[#2137D6] hover:file:bg-[#DBEAFE]"
                />
              </div>
            </div>
        </FormModal>
      )}
    </div>
  );
}
